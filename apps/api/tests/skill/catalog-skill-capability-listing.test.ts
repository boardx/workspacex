import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  asApp,
  ensureDatabase,
  migrateOnce,
  resetOrgs,
  seedOrg,
} from "../support/db";
import {
  appendCatalogSkillDraft,
  createCatalogSkill,
  publishCatalogSkill,
} from "../../src/infrastructure/skill/ai-catalog-skill-storage";

const PLATFORM = "org-platform";
const ORG = "org-catalog-skill-listing-7214";
const ACTOR = "u-org-skill-publisher-7214";

const setActor = (s: { query: (sql: string, params?: unknown[]) => Promise<unknown> }) =>
  s.query("SELECT set_config('app.current_user_id', $1, true)", [ACTOR]);

describe("publishCatalogSkill -> capability_listings projection (#7214, #7211)", () => {
  let teamId = "";

  beforeAll(async () => {
    ensureDatabase();
    await migrateOnce();
  }, 120_000);

  afterAll(async () => {
    await resetOrgs(ORG, PLATFORM);
  });

  beforeEach(async () => {
    await resetOrgs(ORG, PLATFORM);
    await seedOrg({ orgId: PLATFORM, projectId: `${PLATFORM}-p` });
    const fx = await seedOrg({ orgId: ORG, projectId: `${ORG}-p` });
    teamId = fx.teams.energy!;
  });

  it("projects org-owned skills into capability_listings, skips platform org, preserves scope/enabled on rename, and rolls back on collision", async () => {
    // 1. Platform skill publish does NOT insert into capability_listings.
    const plat = await asApp(PLATFORM, (s) =>
      createCatalogSkill(s, PLATFORM, ACTOR, {
        name: "Platform Only Skill 7214",
        stableName: "platform-only-skill-7214",
        description: "Platform",
        content: "# Platform Only",
      }),
    );
    await asApp(PLATFORM, (s) => publishCatalogSkill(s, PLATFORM, plat.id, plat.versionId));
    const platListing = await asApp(PLATFORM, (s) =>
      s.query("SELECT id FROM capability_listings WHERE id = $1", [plat.id]),
    );
    expect(platListing.rows).toHaveLength(0);

    // 2. Org-owned skill publish inserts into capability_listings with org-wide / enabled=true.
    const orgSkill = await asApp(ORG, async (s) => {
      await setActor(s);
      const created = await createCatalogSkill(s, ORG, ACTOR, {
        name: "Org Catalog Skill 7214",
        stableName: "org-catalog-skill-7214",
        description: "Org skill",
        content: "# Org v1",
      });
      await publishCatalogSkill(s, ORG, created.id, created.versionId);
      // Republishing already-published version (#7211 guard) is idempotent.
      await publishCatalogSkill(s, ORG, created.id, created.versionId);
      return created;
    });

    const initialListing = await asApp(ORG, (s) =>
      s.query<{ id: string; org_id: string; kind: string; name: string; scope: string; enabled: boolean }>(
        "SELECT id, org_id, kind, name, scope, enabled FROM capability_listings WHERE org_id = $1 AND id = $2",
        [ORG, orgSkill.id],
      ),
    );
    expect(initialListing.rows).toEqual([
      {
        id: orgSkill.id,
        org_id: ORG,
        kind: "skill",
        name: "Org Catalog Skill 7214",
        scope: "org-wide",
        enabled: true,
      },
    ]);

    // 3. Customize scope/owner_team_id/enabled, then publish a renamed draft -> updates name and preserves customizations.
    await asApp(ORG, (s) =>
      s.query(
        "UPDATE capability_listings SET scope = 'team-only', owner_team_id = $3, enabled = false WHERE org_id = $1 AND id = $2",
        [ORG, orgSkill.id, teamId],
      ),
    );
    const v2 = await asApp(ORG, async (s) => {
      await setActor(s);
      const rev = await appendCatalogSkillDraft(s, ORG, ACTOR, orgSkill.id, {
        name: "Org Catalog Skill Renamed 7214",
        stableName: "org-catalog-skill-7214",
        description: "Org skill v2",
        content: "# Org v2",
      });
      await publishCatalogSkill(s, ORG, orgSkill.id, rev.versionId);
      return rev;
    });
    expect(v2.versionId).not.toBe(orgSkill.versionId);

    const renamedListing = await asApp(ORG, (s) =>
      s.query<{ name: string; scope: string; owner_team_id: string | null; enabled: boolean }>(
        "SELECT name, scope, owner_team_id, enabled FROM capability_listings WHERE org_id = $1 AND id = $2",
        [ORG, orgSkill.id],
      ),
    );
    expect(renamedListing.rows).toEqual([
      {
        name: "Org Catalog Skill Renamed 7214",
        scope: "team-only",
        owner_team_id: teamId,
        enabled: false,
      },
    ]);

    // 4a. Name collision with an existing capability_listings row (different id) rolls back publishCatalogSkill atomically.
    await asApp(ORG, (s) =>
      s.query(
        "INSERT INTO capability_listings (id, org_id, kind, name, scope, owner_team_id, enabled, endpoint) VALUES ($1, $2, 'skill', $3, 'org-wide', NULL, true, NULL)",
        ["existing-skill-listing-7214", ORG, "Colliding Catalog Name 7214"],
      ),
    );
    const nameCollider = await asApp(ORG, async (s) => {
      await setActor(s);
      return createCatalogSkill(s, ORG, ACTOR, {
        name: "Colliding Catalog Name 7214",
        stableName: "colliding-catalog-name-7214",
        description: "Collides by listing name",
        content: "# Name Collider",
      });
    });
    await expect(
      asApp(ORG, async (s) => {
        await setActor(s);
        await publishCatalogSkill(s, ORG, nameCollider.id, nameCollider.versionId);
      }),
    ).rejects.toThrow("CATALOG_NAME_CONFLICT");

    const colliderPublished = await asApp(ORG, async (s) => {
      await setActor(s);
      return s.query<{ published: boolean }>(
        "SELECT published FROM skill_versions WHERE org_id = $1 AND id = $2",
        [ORG, nameCollider.versionId],
      );
    });
    expect(colliderPublished.rows[0]?.published).toBe(false);

    // 4b. Cross-kind id collision in capability_listings rolls back publishCatalogSkill atomically.
    const kindCollider = await asApp(ORG, async (s) => {
      await setActor(s);
      return createCatalogSkill(s, ORG, ACTOR, {
        name: "Kind Collider Skill 7214",
        stableName: "kind-collider-skill-7214",
        description: "Collides by id/kind",
        content: "# Kind Collider",
      });
    });
    await asApp(ORG, (s) =>
      s.query(
        "INSERT INTO capability_listings (id, org_id, kind, name, scope, owner_team_id, enabled, endpoint, abbr, duty) VALUES ($1, $2, 'agent', $3, 'org-wide', NULL, true, NULL, 'KC', 'Agent')",
        [kindCollider.id, ORG, "Existing Agent Same Id"],
      ),
    );
    await expect(
      asApp(ORG, async (s) => {
        await setActor(s);
        await publishCatalogSkill(s, ORG, kindCollider.id, kindCollider.versionId);
      }),
    ).rejects.toThrow("CATALOG_NAME_CONFLICT");

    const kindColliderPublished = await asApp(ORG, async (s) => {
      await setActor(s);
      return s.query<{ published: boolean }>(
        "SELECT published FROM skill_versions WHERE org_id = $1 AND id = $2",
        [ORG, kindCollider.versionId],
      );
    });
    expect(kindColliderPublished.rows[0]?.published).toBe(false);
  });
});
