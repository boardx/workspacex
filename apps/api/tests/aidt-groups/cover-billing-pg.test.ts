// @global-scope-fixture table:credit_wallets: one random payer per case, rolled back with the tenant savepoint.
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Transformer } from "@napi-rs/image";
import { GLOBAL_IMAGE_CUSTOMER_FEN } from "@repo/contracts/billing-consumption";
import { imageSize } from "image-size";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { AidtGroupsService } from "../../src/application/aidt-groups/service";
import { toOrgId } from "../../src/domain/org-id";
import { aidtImages } from "../../src/infrastructure/aidt-groups/aidt-images";
import { PgAidtGroupRepository } from "../../src/infrastructure/aidt-groups/pg-aidt-group-repository";
import { creditUsageMeter } from "../../src/infrastructure/billing/credit-usage-meter";
import { appConfig } from "../../src/infrastructure/db/pg-config";
import { PgDatabase } from "../../src/infrastructure/db/pg-database";
import { PgIdentityRepository } from "../../src/infrastructure/identity/pg-identity-repository";
import { AidtGroupsController } from "../../src/interface/controllers/aidt-groups.controller";
import { ensureDatabase, migrateOnce } from "../support/db";

const download = vi.fn(async () => ({
  bytes: await Transformer.fromRgbaPixels(new Uint8Array(1024 * 1024 * 4).fill(210), 1024, 1024).png(),
}));
vi.mock("../../src/infrastructure/agent-run/generated-image-downloader", () => ({
  createGeneratedImageDownloader: () => ({ download }),
}));

beforeAll(async () => { ensureDatabase(); await migrateOnce(); }, 120_000);
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); download.mockClear(); });

const model = "qwen-image-3.0";
const schedule = Object.entries(GLOBAL_IMAGE_CUSTOMER_FEN).map(([modelId, customerAmountMinor]) => ({
  modelProvider: "bailian-image", modelId, unit: "image", customerAmountMinor, currency: "CNY",
  quantum: "1", hundredthsPerQuantum: customerAmountMinor, version: "test-price", catalogVersion: "test-catalog",
}));

it.each([
  { active: false, quota: false, configured: true, rejection: "AIDT_IMAGE_TARIFF_MISSING" },
  { active: true, quota: true, configured: true, rejection: "AIDT_IMAGE_QUOTA_UNSUPPORTED" },
  { active: true, quota: false, configured: false, rejection: "AIDT_IMAGE_NOT_CONFIGURED" },
  { active: true, quota: false, configured: true, rejection: null },
])("checks cover billing with tariff=$active, quota=$quota, provider=$configured", async ({ active, quota, configured, rejection }) => {
  const orgId = toOrgId("aidt-cover-" + randomUUID()), userId = randomUUID();
  const directory = await mkdtemp(join(tmpdir(), "aidt-cover-receipts-"));
  vi.stubEnv("WORKSPACEX_CREDIT_RECEIPT_DIR", directory);
  vi.stubEnv("WORKSPACEX_EDITION", "cloud");
  const quotaFlag = quota ? "1" : "0";
  vi.stubEnv("KERNEL_AI_PRODUCT_QUOTA_ENABLED", quotaFlag);
  const vendor = vi.fn()
    .mockResolvedValueOnce(Response.json({ output: { task_id: "cover-task" } }))
    .mockResolvedValueOnce(Response.json({
      output: { task_status: "SUCCEEDED", choices: [{ message: { content: [{ image: "https://fixture.invalid/cover.png" }] } }] },
      usage: { output_image_count: 1 },
    }));
  vi.stubGlobal("fetch", vendor);
  const db = new PgDatabase(appConfig());
  try {
    const images = aidtImages(new PgIdentityRepository(db), creditUsageMeter(db), {
      WORKSPACEX_EDITION: "cloud", KERNEL_AI_PRODUCT_QUOTA_ENABLED: quotaFlag,
      KERNEL_IMAGE_PROVIDER: "bailian", KERNEL_MODEL_API_KEY: configured ? "fixture" : "",
      KERNEL_BAILIAN_IMAGE_BASE_URL: "https://fixture.invalid", KERNEL_BAILIAN_IMAGE_MODEL_ID: model,
    });
    const api = new AidtGroupsController(new AidtGroupsService(new PgAidtGroupRepository(db), () => true, {
      productQuotaEnabled: quota, provider: "fixture", configuredId: "",
      port: { complete: vi.fn() }, orgModels: { findAnyPublished: async () => null },
    }, images));
    // Nested calls reuse this session. Isolate the two possible schedules even when
    // other suites have already activated or are concurrently changing global prices.
    await db.withTenant(orgId, async s => {
      await s.query("SET LOCAL ROLE app_rw");
      await s.query("SAVEPOINT cover_fixture");
      await s.query("CREATE TEMP TABLE credit_global_image_schedule (LIKE public.credit_global_image_schedule INCLUDING ALL) ON COMMIT DROP");
      if (active) await s.query(`INSERT INTO pg_temp.credit_global_image_schedule(revision,catalog_version,schedule)
        VALUES ('test-revision','test-catalog',$1::jsonb)`, [JSON.stringify(schedule)]);
      await s.query("INSERT INTO organizations(id,name,kind) VALUES ($1,'课堂','organization')", [orgId]);
      await s.query("INSERT INTO org_memberships(user_id,org_id,org_role) VALUES ($1,$2,'admin')", [userId, orgId]);
      await s.query("INSERT INTO credit_wallets(owner_type,owner_id,balance) VALUES ('user',$1,20000)", [userId]);

      const cover = api.cover({ orgId, userId }, { name: "第一组" });
      if (rejection) {
        await expect(cover).rejects.toMatchObject({ status: 503, response: { reasonCode: rejection } });
        expect(vendor).not.toHaveBeenCalled();
        expect(download).not.toHaveBeenCalled();
      } else {
        const { dataUrl } = await cover;
        const { width, height, type } = imageSize(Buffer.from(dataUrl.split(",")[1]!, "base64"));
        expect(type).toBe("jpg");
        expect(width / height).toBe(16 / 9);
        expect(vendor).toHaveBeenCalledTimes(2);
        expect(vendor.mock.calls[0]?.[1]).toMatchObject({ method: "POST" });
        expect(vendor.mock.calls[1]?.[0]).toMatch(/\/tasks\/cover-task$/);
        expect(download).toHaveBeenCalledTimes(1);
      }
      const ledger = await s.query(`SELECT r.state,r.model_id,e.outcome,e.native_unit,e.native_quantity::text,
          (t.credits > 0 AND t.credits * 100 = r.debited_hundredths) AS charged
        FROM credit_consumption_requests r LEFT JOIN token_usage_events e ON e.id=r.request_id
        LEFT JOIN credit_transactions t ON t.source_type='model_request' AND t.source_id=r.request_id
        WHERE r.org_id=$1 AND r.user_id=$2`, [orgId, userId]);
      expect(ledger.rows).toEqual(rejection ? [] : [{
        state: "settled", model_id: model, outcome: "succeeded", native_unit: "image", native_quantity: "1", charged: true,
      }]);
      await s.query("ROLLBACK TO SAVEPOINT cover_fixture");
    });
  } finally {
    await db.close();
    await rm(directory, { recursive: true, force: true });
  }
});
