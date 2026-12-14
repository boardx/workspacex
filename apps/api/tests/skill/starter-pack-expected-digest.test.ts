import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  addOrgMember,
  asApp,
  ensureDatabase,
  migrateOnce,
  resetOrgs,
  seedOrg,
} from "../support/db";

process.env.KERNEL_ALLOW_TEST_PRINCIPAL = "1";
process.env.KERNEL_QUIET = "1";

const ORG = "org-starter-expected-digest";
const ADMIN = "u-starter-digest-admin";
const PACK_ID = "digest-test-pack";
const PACK_VERSION = "1.0.0";

const sha256 = (value: string | Buffer): string =>
  createHash("sha256").update(value).digest("hex");

let app: NestExpressApplication;
let base = "";
let packRoot = "";
let packDigest = "";

function writeSignedPack(): string {
  const content = "# Digest Test Skill\n\nVerify expectedPackDigest end-to-end.\n";
  const unsigned = {
    schemaVersion: 1 as const,
    packId: PACK_ID,
    packVersion: PACK_VERSION,
    skills: [
      {
        stableName: "digest-test-skill",
        name: "Digest Test Skill",
        semanticVersion: "1.0.0",
        manifest: { description: "Digest test", entrypoint: "SKILL.md" },
        files: [
          {
            path: "SKILL.md",
            mediaType: "text/markdown",
            digest: sha256(Buffer.from(content)),
            contentBase64: Buffer.from(content).toString("base64"),
          },
        ],
      },
    ],
  };
  const computedDigest = sha256(JSON.stringify(unsigned));
  const dir = join(packRoot, PACK_ID);
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, `${PACK_VERSION}.json`),
    `${JSON.stringify({ ...unsigned, packDigest: computedDigest }, null, 2)}\n`,
  );
  return computedDigest;
}

describe("POST /admin/skills/starter-pack-imports expectedPackDigest (#7213)", () => {
  const prevPackRoot = process.env.SKILL_STARTER_PACK_ROOT;

  beforeAll(async () => {
    ensureDatabase();
    await migrateOnce();
    packRoot = mkdtempSync(join(tmpdir(), "wsx-expected-digest-"));
    packDigest = writeSignedPack();
    process.env.SKILL_STARTER_PACK_ROOT = packRoot;
    const { createApp } = await import("../../src/main");
    app = await createApp();
    await app.listen(0, "127.0.0.1");
    base = await app.getUrl();
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await resetOrgs(ORG);
    rmSync(packRoot, { recursive: true, force: true });
    if (prevPackRoot === undefined) delete process.env.SKILL_STARTER_PACK_ROOT;
    else process.env.SKILL_STARTER_PACK_ROOT = prevPackRoot;
  });

  beforeEach(async () => {
    await resetOrgs(ORG);
    await seedOrg({ orgId: ORG, projectId: `${ORG}-project` });
    await addOrgMember(ORG, ADMIN, "admin", null);
  });

  const postImport = (body: Record<string, unknown>) =>
    fetch(`${base}/admin/skills/starter-pack-imports`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-kernel-test-principal": `${ADMIN}:${ORG}`,
      },
      body: JSON.stringify(body),
    });

  it("rejects a mismatched expectedPackDigest with 422 SKILL_STARTER_PACK_INVALID and 0 DB writes", async () => {
    const wrongDigest = packDigest.startsWith("0") ? `1${packDigest.slice(1)}` : `0${packDigest.slice(1)}`;
    const res = await postImport({
      packId: PACK_ID,
      packVersion: PACK_VERSION,
      idempotencyKey: randomUUID(),
      expectedPackDigest: wrongDigest,
    });
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ reasonCode: "SKILL_STARTER_PACK_INVALID" });

    const counts = await asApp(ORG, async (s) => {
      await s.query("SELECT set_config('app.current_user_id', $1, true)", [ADMIN]);
      const imports = await s.query<{ n: string }>(
        "SELECT count(*)::text AS n FROM starter_pack_imports WHERE org_id = $1",
        [ORG],
      );
      const skills = await s.query<{ n: string }>(
        "SELECT count(*)::text AS n FROM skills WHERE org_id = $1",
        [ORG],
      );
      return {
        imports: Number(imports.rows[0]?.n ?? 0),
        skills: Number(skills.rows[0]?.n ?? 0),
      };
    });
    expect(counts).toEqual({ imports: 0, skills: 0 });
  });

  it("imports with 201 and replays with 200 when expectedPackDigest matches", async () => {
    const idempotencyKey = randomUUID();
    const first = await postImport({
      packId: PACK_ID,
      packVersion: PACK_VERSION,
      idempotencyKey,
      expectedPackDigest: packDigest,
    });
    expect(first.status).toBe(201);
    const body = (await first.json()) as { packDigest: string; status: string };
    expect(body.packDigest).toBe(packDigest);
    expect(body.status).toBe("succeeded");

    const replay = await postImport({
      packId: PACK_ID,
      packVersion: PACK_VERSION,
      idempotencyKey,
      expectedPackDigest: packDigest,
    });
    expect(replay.status).toBe(200);
  });

  it("remains backward compatible when expectedPackDigest is omitted", async () => {
    const res = await postImport({
      packId: PACK_ID,
      packVersion: PACK_VERSION,
      idempotencyKey: randomUUID(),
    });
    expect(res.status).toBe(201);
  });
});
