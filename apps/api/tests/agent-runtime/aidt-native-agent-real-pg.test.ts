import "reflect-metadata";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { PgDatabase } from "../../src/infrastructure/db/pg-database";
import { appConfig } from "../../src/infrastructure/db/pg-config";
import { PgAidtNativeAgentRepository } from "../../src/infrastructure/agent/pg-aidt-native-agent-repository";
import { republishSystemAgentVersion } from "../../src/infrastructure/agent/pg-system-agent-repository";
import { AidtStagesController } from "../../src/interface/controllers/aidt-stages.controller";
import { AidtStagesService } from "../../src/application/aidt-stages/service";
import { AidtStageError } from "../../src/domain/aidt-stages/errors";
import { aidtNativeAgentStep } from "../../src/application/agent/aidt-native-agent";
import { toOrgId } from "../../src/domain/org-id";
import type { AidtGuideStage } from "@repo/contracts/aidt-workshop/guide";
import { asApp, ensureDatabase, migrateOnce } from "../support/db";
import { createBridgePgFixture } from "../aidt-run-context/support/real-pg-fixture";

let db: PgDatabase;
beforeAll(async () => { ensureDatabase(); await migrateOnce(); db = new PgDatabase(appConfig()); });
afterAll(async () => { await db?.close(); });

it("publishes real selectable step agents pinned to the authorized thread's exact Skill, idempotently and tenant-isolated", async () => {
  const f = await createBridgePgFixture(db);
  const repo = new PgAidtNativeAgentRepository(db);
  try {
    expect(await repo.ensure(f.actor, { threadId: f.threadId, stageId: 1 })).toBeUndefined();
    const ids = new Set<string>();
    for (const stageId of [1, 2, 3, 4, 5, 6, 7] as const) {
      const pin = await f.mountApprovedSkill(stageId === 7 ? "aidt-project-summary" : "aidt-methods",
        stageId === 7 ? "1.0.4" : "1.4.2", aidtNativeAgentStep(stageId).skill);
      const [first, second] = await Promise.all([repo.ensure(f.actor, { threadId: f.threadId, stageId }), repo.ensure(f.actor, { threadId: f.threadId, stageId })]);
      expect(first).toBeTruthy(); expect(second).toBe(first); ids.add(first!);
      expect(await repo.accepts(f.orgId, first!)).toBe(true);
      expect(await repo.accepts(f.otherOrgId, first!)).toBe(false);
      const version = await asApp(f.orgId, s => s.query<{ id: string; skill_version_ids: string[]; catalog_source: string; listing_id: string }>(
        `SELECT v.id,v.skill_version_ids,v.catalog_source,c.id AS listing_id FROM agents a JOIN agent_versions v ON v.id=a.published_version_id
         JOIN capability_listings c ON c.id=a.id AND c.org_id=a.org_id WHERE a.org_id=$1 AND a.id=$2`, [f.orgId, first]));
      expect(version.rows[0]).toMatchObject({ skill_version_ids: [pin.versionId], catalog_source: "official", listing_id: first });
      expect(await repo.accepts(f.orgId, first!, version.rows[0]!.id)).toBe(true);
      expect(await repo.accepts(f.orgId, first!, "unrelated-version")).toBe(false);
      // A queued run attests its immutable version even if publication advances.
      await republishSystemAgentVersion(db, { instructions: "新版角色不再是步骤引导师" }, {
        orgId: f.orgId, agentId: first!, creatorId: f.studentId, provider: "deep-agent", modelId: "test-model", semanticLabel: "changed", now: new Date(),
      });
      expect(await repo.accepts(f.orgId, first!)).toBe(false);
      expect(await repo.accepts(f.orgId, first!, version.rows[0]!.id)).toBe(true);
      await asApp(f.orgId, s => s.query("UPDATE agents SET published_version_id=NULL WHERE org_id=$1 AND id=$2", [f.orgId, first]));
      expect(await repo.accepts(f.orgId, first!, version.rows[0]!.id)).toBe(false);
      await asApp(f.orgId, s => s.query("UPDATE agents SET published_version_id=$3 WHERE org_id=$1 AND id=$2", [f.orgId, first, version.rows[0]!.id]));
    }
    expect(ids.size).toBe(7);
    const ordinary = await f.publishAgent([]);
    expect(await repo.accepts(f.orgId, ordinary.agentId)).toBe(false);
  } finally { await f.cleanup(); }
});

it("never initializes an Agent before project/entity authorization, and maps the report entry to logical step seven", async () => {
  const service: AidtStagesService = Object.create(AidtStagesService.prototype);
  const lookup = vi.spyOn(service, "entityThread").mockRejectedValue(new AidtStageError("AIDT_STAGE_READONLY"));
  const ensure = vi.fn(async (_actor: { orgId: string; userId: string }, _input: { threadId: string; stageId: AidtGuideStage }) => "published-aidt-agent");
  const controller = new AidtStagesController(service, undefined, { ensure, accepts: async () => true });
  const principal = { orgId: toOrgId("org-controller"), userId: "student" };
  const entity = "00000000-0000-4000-8000-000000000001";
  await expect(controller.entityThread(principal, "p", "1", entity, { purpose: "stage" })).rejects.toMatchObject({ status: 403 });
  expect(ensure).not.toHaveBeenCalled();
  lookup.mockResolvedValue({ threadId: "authorized-report-thread" });
  await expect(controller.entityThread(principal, "p", "6", "group-report", { purpose: "report" })).resolves.toEqual({ threadId: "authorized-report-thread", defaultAgentId: "published-aidt-agent" });
  expect(ensure).toHaveBeenCalledWith(principal, { threadId: "authorized-report-thread", stageId: 7 });
});
