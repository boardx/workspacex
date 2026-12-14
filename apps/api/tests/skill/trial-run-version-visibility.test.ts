import { createHash } from "node:crypto";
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
process.env.KERNEL_SKILL_TRIALRUN_AUTOSTART = "0";

const ORG_A = "org-trial-vis-a";
const ORG_B = "org-trial-vis-b";
const PLATFORM = "org-platform";
const ACTOR_A = "u-trial-vis-a";
const ACTOR_B = "u-trial-vis-b";
const PLATFORM_ACTOR = "u-trial-vis-plat";

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

let app: NestExpressApplication;
let base = "";

async function seedSkillVersion(opts: {
  orgId: string;
  skillId: string;
  versionId: string;
  creatorId: string;
  published: boolean;
  publicAll?: boolean;
  enabledInOrg?: string;
}): Promise<void> {
  const content = `# ${opts.skillId}`;
  await asApp(opts.orgId, async (s) => {
    await s.query("SELECT set_config('app.current_user_id', $1, true)", [opts.creatorId]);
    await s.query(
      `INSERT INTO skills (id, org_id, stable_name, name, status, creator_id, created_at, updated_at)
       VALUES ($1, NULLIF($2::text, 'org-platform'), $3, $4, 'enabled', $5, now(), now())`,
      [opts.skillId, opts.orgId, opts.skillId, opts.skillId, opts.creatorId],
    );
    await s.query(
      `INSERT INTO skill_versions
         (id, org_id, skill_id, semantic_label, content_digest, manifest, creator_id, created_at, published)
       VALUES ($1, NULLIF($2::text, 'org-platform'), $3, 'v1', $4, '{}'::jsonb, $5, now(), false)`,
      [opts.versionId, opts.orgId, opts.skillId, sha256(content), opts.creatorId],
    );
    await s.query(
      `INSERT INTO skill_version_files (org_id, version_id, path, content, media_type, digest)
       VALUES (NULLIF($1::text, 'org-platform'), $2, 'SKILL.md', $3::bytea, 'text/markdown', $4)`,
      [opts.orgId, opts.versionId, Buffer.from(content, "utf8"), sha256(content)],
    );
    if (opts.published) {
      await s.query("SELECT wave2_publish_skill_version($1, $2)", [opts.orgId, opts.versionId]);
      if (opts.publicAll) {
        await s.query(
          `INSERT INTO ai_catalog_publications
             (org_id, kind, entity_id, version_id, published_by, publisher_org_id, audience, target_org_ids)
           VALUES ($1, 'skill', $2, $3, $4, $1, 'all', '{}')`,
          [opts.orgId, opts.skillId, opts.versionId, opts.creatorId],
        );
      }
    }
  });
  if (opts.enabledInOrg) {
    await asApp(opts.enabledInOrg, async (s) => {
      await s.query(
        `INSERT INTO ai_catalog_enablements
           (org_id, kind, origin_id, origin_version_id, local_id, local_version_id, enabled_by, idempotency_key)
         VALUES ($1, 'skill', $2, $3, $2, $3, $4, $5)`,
        [opts.enabledInOrg, opts.skillId, opts.versionId, ACTOR_A, `enable-${opts.versionId}`],
      );
    });
  }
}

describe("POST /skill-versions/:versionId/trial-run version accessibility gate (#7205)", () => {
  beforeAll(async () => {
    ensureDatabase();
    await migrateOnce();
    const { createApp } = await import("../../src/main");
    app = await createApp();
    await app.listen(0, "127.0.0.1");
    base = await app.getUrl();
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await resetOrgs(ORG_A, ORG_B, PLATFORM);
  });

  beforeEach(async () => {
    await resetOrgs(ORG_A, ORG_B, PLATFORM);
    await seedOrg({ orgId: PLATFORM, projectId: `${PLATFORM}-p` });
    await seedOrg({ orgId: ORG_A, projectId: `${ORG_A}-p` });
    await seedOrg({ orgId: ORG_B, projectId: `${ORG_B}-p` });
    await addOrgMember(ORG_A, ACTOR_A, "admin", null);
    await addOrgMember(ORG_B, ACTOR_B, "admin", null);
  });

  const postTrialRun = (actorId: string, orgId: string, versionId: string) =>
    fetch(`${base}/skill-versions/${versionId}/trial-run`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-kernel-test-principal": `${actorId}:${orgId}`,
      },
      body: JSON.stringify({ versionId, sampleInput: "hello" }),
    });

  const countTrialRuns = async (orgId: string, versionId: string) =>
    asApp(orgId, async (s) => {
      const r = await s.query<{ n: string }>(
        "SELECT count(*)::text AS n FROM skill_trial_runs WHERE org_id = $1 AND version_id = $2",
        [orgId, versionId],
      );
      return Number(r.rows[0]?.n ?? 0);
    });

  it("allows own-org draft, own-org published, and authorized platform-shared versions", async () => {
    await seedSkillVersion({
      orgId: ORG_A,
      skillId: "sk-own-draft",
      versionId: "sv-own-draft",
      creatorId: ACTOR_A,
      published: false,
    });
    await seedSkillVersion({
      orgId: ORG_A,
      skillId: "sk-own-pub",
      versionId: "sv-own-pub",
      creatorId: ACTOR_A,
      published: true,
    });
    await seedSkillVersion({
      orgId: PLATFORM,
      skillId: "sk-plat-shared",
      versionId: "sv-plat-shared",
      creatorId: PLATFORM_ACTOR,
      published: true,
      publicAll: true,
      enabledInOrg: ORG_A,
    });

    for (const versionId of ["sv-own-draft", "sv-own-pub", "sv-plat-shared"]) {
      const res = await postTrialRun(ACTOR_A, ORG_A, versionId);
      expect(res.status, versionId).toBe(201);
      const body = (await res.json()) as { asyncTaskId: string | null; trialRun: unknown };
      expect(body.trialRun).toBeNull();
      expect(body.asyncTaskId).toBeTruthy();
      expect(await countTrialRuns(ORG_A, versionId)).toBe(1);
    }
  });

  it("rejects foreign-org, unenabled platform, and nonexistent versionIds with bare 404 and 0 enqueued rows", async () => {
    await seedSkillVersion({
      orgId: ORG_B,
      skillId: "sk-foreign-pub",
      versionId: "sv-foreign-pub",
      creatorId: ACTOR_B,
      published: true,
    });
    await seedSkillVersion({
      orgId: PLATFORM,
      skillId: "sk-plat-unenabled",
      versionId: "sv-plat-unenabled",
      creatorId: PLATFORM_ACTOR,
      published: true,
      publicAll: true,
    });

    for (const versionId of ["sv-foreign-pub", "sv-plat-unenabled", "sv-does-not-exist"]) {
      const res = await postTrialRun(ACTOR_A, ORG_A, versionId);
      expect(res.status, versionId).toBe(404);
      const body = (await res.json()) as { reasonCode?: string };
      expect(body.reasonCode).toBeUndefined();
      expect(await countTrialRuns(ORG_A, versionId)).toBe(0);
    }
  });
});
