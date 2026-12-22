import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import * as customerSuccess from "../../scripts/build-work-customer-success-skill-pack";
import * as engineering from "../../scripts/build-work-engineering-skill-pack";
import * as executive from "../../scripts/build-work-executive-skill-pack";
import * as operations from "../../scripts/build-work-operations-skill-pack";
import * as product from "../../scripts/build-work-product-skill-pack";
import * as research from "../../scripts/build-work-research-skill-pack";
import * as resolution from "../../scripts/build-work-resolution-skill-pack";
import * as sales from "../../scripts/build-work-sales-skill-pack";
import { discloseDecided } from "../../src/application/security/permission-filter";
import { importSkillStarterPack } from "../../src/application/skill-import/import-skill-starter-pack";
import { decide } from "../../src/domain/identity/permission-decision";
import { checkWorkSkillManifests } from "../../src/domain/skill/work-skill-import-check";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";
import { toOrgId } from "../../src/domain/org-id";
import { PgAgentRunRepository } from "../../src/infrastructure/agent-run/pg-agent-run-repository";
import { PgDatabase } from "../../src/infrastructure/db/pg-database";
import { appConfig, migrationConfig } from "../../src/infrastructure/db/pg-config";
import { PgIdentityRepository } from "../../src/infrastructure/identity/pg-identity-repository";
import { FileSkillStarterPackSource } from "../../src/infrastructure/skill/file-skill-starter-pack-source";
import { PgEnabledSkillVersionReader } from "../../src/infrastructure/skill/pg-enabled-skill-version-reader";
import { PgSkillStarterImportRepository } from "../../src/infrastructure/skill/pg-skill-starter-import-repository";
import { discoverWorkSkillPackages } from "../../src/infrastructure/work-eval/fs-work-stack-gates";
import { addOrgMember, asApp, ensureDatabase, migrateOnce, resetOrgs, seedOrg } from "../support/db";

const repo = fileURLToPath(new URL("../../../../", import.meta.url));
const families = [customerSuccess, engineering, executive, operations, product, research, resolution, sales];

it("imports all current Work Skills, pins their versions and preserves tenant isolation on replay", async () => {
  ensureDatabase();
  await migrateOnce();
  const orgId = toOrgId("work-skills-" + randomUUID());
  const otherOrgId = toOrgId("work-skills-control-" + randomUUID());
  const actorId = "work-skills-admin-" + randomUUID();
  const database = new PgDatabase(migrationConfig());
  const runtimeDb = new PgDatabase(appConfig());
  const deps = {
    identities: new PgIdentityRepository(database),
    packs: new FileSkillStarterPackSource(resolve(repo, "skills/starter-packs")),
    imports: new PgSkillStarterImportRepository(database),
  };
  try {
    await seedOrg({ orgId, projectId: "project-" + orgId });
    await seedOrg({ orgId: otherOrgId, projectId: "project-" + otherOrgId });
    await addOrgMember(orgId, actorId, "admin", null);
    const expectedVersions = new Map<string, string>();
    for (const family of families) {
      const packId = family.PACK_ID;
      const packVersion = family.PACK_VERSION;
      const raw = await deps.packs.load(packId, packVersion);
      const pack = verifySkillStarterPack(raw, { packId, packVersion });
      const checked = checkWorkSkillManifests(pack);
      if (checked.kind !== "ok") throw new Error(packId + " failed manifest checks");
      for (const skill of pack.skills) {
        const manifest = checked.manifests.get(skill.stableName);
        expect(manifest, packId + " must carry Work metadata for " + skill.stableName).toBeDefined();
        const stableId = manifest!.stableId;
        if (expectedVersions.has(stableId)) expect(expectedVersions.get(stableId), stableId).toBe(skill.semanticVersion);
        expectedVersions.set(stableId, skill.semanticVersion);
      }
      const command = { actorId, orgId, packId, packVersion, idempotencyKey: "acceptance:" + packId };
      const imported = await importSkillStarterPack(deps, command);
      expect(imported.created, packId).toBe(true);
      const replay = await importSkillStarterPack(deps, command);
      expect(replay.created, packId).toBe(false);
      expect(replay.result).toEqual(imported.result);
    }
    const expectedIds = [...new Set(discoverWorkSkillPackages(repo)
      .map(item => item.stableId)
      .filter(id => /^S\d{3}$/.test(id)))].sort();
    expect([...expectedVersions.keys()].sort()).toEqual(expectedIds);
    expect(expectedIds).toHaveLength(83);

    const readVersions = (scope: typeof orgId) => asApp(scope, client =>
      client.query<{ stable_id: string; semantic_label: string }>(
        `SELECT c.stable_id, v.semantic_label
           FROM skill_catalog_entries c
           JOIN skill_versions v ON v.org_id=c.org_id AND v.skill_id=c.skill_id AND v.published
          WHERE c.org_id=$1
          ORDER BY c.stable_id, v.semantic_label`,
        [orgId],
      ));
    expect((await readVersions(orgId)).rows).toEqual(
      expectedIds.map(id => ({ stable_id: id, semantic_label: expectedVersions.get(id) })),
    );
    expect((await readVersions(otherOrgId)).rows).toEqual([]);

    // #8571: Chat must load the same internal Work versions it pinned, even without platform G5.
    const internal = await runtimeDb.withTenant(orgId, session => session.query<{ version_id: string }>(
      `SELECT p.version_id FROM ai_catalog_publications p
         JOIN skill_versions v ON v.id=p.version_id AND v.skill_id=p.entity_id
        WHERE p.kind='skill' AND p.publisher_org_id=$1 AND p.audience='internal'
          AND v.org_id=$1 AND v.manifest->'work' IS NOT NULL`,
      [orgId],
    ));
    const internalIds = new Set(internal.rows.map(row => row.version_id));
    expect(internalIds.size).toBe(expectedIds.length);
    const reader = new PgEnabledSkillVersionReader(runtimeDb);
    const readPins = async () => {
      const snapshot = await reader.currentEnabledSkillVersionIds(
        orgId, { projectId: null, threadId: "thread-" + orgId },
      );
      const disclosed = discloseDecided(snapshot, decide({
        decisionId: randomUUID(), action: "skill.read", org: { role: "admin", teamId: null },
        project: null, scope: { scope: "org-wide", ownerTeamId: null },
      }));
      if (!("payload" in disclosed)) throw new Error("Work Skill snapshot withheld");
      return disclosed.payload;
    };
    const pins = await readPins();
    expect(new Set(pins.filter(id => internalIds.has(id)))).toEqual(internalIds);
    const runs = new PgAgentRunRepository(runtimeDb);
    const loaded = await runs.readPinnedSkills(orgId, pins, actorId);
    expect(loaded.map(skill => skill.versionId)).toEqual(pins);
    expect(await runs.readPinnedSkills(otherOrgId, [...internalIds])).toEqual([]);

    // Disabling the listing must invalidate both new selections and old snapshots.
    const [disabled] = [...internalIds];
    const changed = await asApp(orgId, client => client.query(
      `UPDATE capability_listings SET enabled=false
        WHERE org_id=$1 AND kind='skill' AND id=(SELECT skill_id FROM skill_versions WHERE id=$2)`,
      [orgId, disabled],
    ));
    expect(changed.rowCount).toBe(1);
    expect(await readPins()).toEqual(pins.filter(id => id !== disabled));
    expect(await runs.readPinnedSkills(orgId, [disabled!], actorId)).toEqual([]);
  } finally {
    await runtimeDb.close();
    await database.close();
    await resetOrgs(orgId, otherOrgId);
  }
}, 120_000);
