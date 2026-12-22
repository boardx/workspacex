import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DatabasePort, TenantSession } from "../../src/application/ports/database.port";
import { PLATFORM_ORG_ID } from "../../src/domain/org-id";
import { importPayloadDigest, skillContentDigest, verifySkillStarterPack } from "../../src/domain/skill/starter-pack";
import { SERVICE_ACTOR_ID } from "../../src/infrastructure/skill/ensure-platform-skill-catalog";
import { enabledPlatformSkillPacks, standardPackKey } from "../../src/infrastructure/skill/ensure-standard-skill-packs";
import { REPO_SKILL_STARTER_PACK_ROOT } from "../../src/infrastructure/skill/file-skill-starter-pack-source";
import { canRepairStandardSkillPack, checkStandardSkillPack, matchingLegacyPack } from "../../src/infrastructure/skill/standard-skill-pack-health";

// Use the actual shipped package. Only the PostgreSQL results are controlled.
const pack = enabledPlatformSkillPacks().find(p => p.packId === "standard-methods")!;
const shipped = (packVersion: string, packId = pack.packId) => verifySkillStarterPack(JSON.parse(readFileSync(
  `${REPO_SKILL_STARTER_PACK_ROOT}/${packId}/${packVersion}.json`, "utf8",
)), { packId, packVersion });
const manifest = shipped(pack.packVersion);
const names = manifest.skills.map(skill => skill.stableName);
const maau = names.indexOf("maau-canvas");

function fixture(source = manifest) {
  const catalog = source.skills.map((skill, i) => ({
    id: `skill-${i}`, version_id: `version-${i}`, stable_name: skill.stableName,
    name: skill.name, status: "enabled", service_version: true, published: true,
    semantic_label: skill.semanticVersion, legacy_conflict: false,
    content_digest: skillContentDigest(skill), manifest: skill.manifest, managed: true,
    audience: "all", targets: 0, from_pack: true, listing_disabled: false,
    files: Object.fromEntries(skill.files.map(file => [file.path, [file.mediaType, file.digest]])),
  }));
  const result = {
    ...pack, importId: "import", packDigest: manifest.packDigest, status: "succeeded",
    skillIds: catalog.map(row => row.id), versionIds: catalog.map(row => row.version_id),
    importedAt: "2026-12-22T00:00:00.000Z",
  };
  const record = {
    id: result.importId, administrator_id: SERVICE_ACTOR_ID, status: result.status, pack_id: pack.packId, pack_version: pack.packVersion,
    pack_digest: manifest.packDigest, payload_digest: importPayloadDigest(pack),
    result_json: result, metadata_only: false,
  };
  const imports = [record];
  const calls: { sql: string; params?: readonly unknown[] }[] = [];
  const db: DatabasePort = {
    async withTenant(org, run) {
      expect(org).toBe(PLATFORM_ORG_ID);
      const session: TenantSession = {
        async query<R>(sql: string, params?: readonly unknown[]) {
          calls.push({ sql, params });
          return { rows: (sql.includes("FROM skills sk") ? catalog : imports) as R[] };
        },
      };
      return run(session);
    },
    withoutTenant: vi.fn(),
    close: vi.fn(),
  };
  return { db, catalog, record, result, imports, calls };
}

function legacyFixture(version = "1.5.2", packId = pack.packId) {
  const state = fixture(shipped(version, packId));
  state.record.status = "failed";
  Object.assign(state.record, { result_json: null });
  for (const row of state.catalog) Object.assign(row, {
    from_pack: false, managed: false, audience: null, targets: null,
  });
  return state;
}

describe("platform standard Skill pack readback", () => {
  beforeEach(() => { vi.stubEnv("SKILL_STARTER_PACK_ROOT", REPO_SKILL_STARTER_PACK_ROOT); });
  afterEach(() => { vi.unstubAllEnvs(); });

  it("checks the platform receipt and latest release by ID in two scoped reads, independent of row order", async () => {
    const { db, catalog, calls, result } = fixture();
    expect(maau).toBeGreaterThanOrEqual(0);
    catalog.reverse();
    expect(await checkStandardSkillPack(db, pack)).toEqual({ ok: true, code: "OK", missing: [] });
    expect(db.withoutTenant).not.toHaveBeenCalled();
    expect(calls).toHaveLength(2);
    expect(calls[0]!.params).toEqual([PLATFORM_ORG_ID, standardPackKey(pack)]);
    expect(calls[1]!.params?.slice(0, 2)).toEqual([PLATFORM_ORG_ID, result.skillIds]);
    for (const { sql } of calls) {
      expect(sql).toMatch(/^SELECT /);
      expect(sql).not.toMatch(/\b(?:UPDATE|INSERT|DELETE|set_config)\b/i);
    }
    expect(calls[1]!.sql).toContain("sk.org_id IS NULL");
    expect(calls[1]!.sql).toContain("ORDER BY created_at DESC, id DESC LIMIT 1");
    expect(calls[1]!.sql).toContain("p.publisher_org_id=$1");
    expect(calls[1]!.sql).toContain("p.version_id=v.id");
    expect(calls[1]!.sql).toContain("sha256(f.content)");
  });

  it("rejects unshipped paths and missing package files before any database read", async () => {
    const { db, calls } = fixture();
    const bad = { ...pack, packId: "../outside" };
    expect(await checkStandardSkillPack(db, bad)).toMatchObject({ ok: false, code: "PACK_NOT_SHIPPED" });
    vi.stubEnv("SKILL_STARTER_PACK_ROOT", `${REPO_SKILL_STARTER_PACK_ROOT}/missing-fixture`);
    expect(await checkStandardSkillPack(db, pack)).toMatchObject({ ok: false, code: "PACK_UNAVAILABLE" });
    expect(calls).toHaveLength(0);
  });

  it.each([
    ["absent", "IMPORT_MISSING"], ["failed", "IMPORT_FAILED"], ["pending", "IMPORT_PENDING"],
  ])("does not treat an %s import as proof of publication", async (status, code) => {
    const { db, record, imports, calls } = fixture();
    if (status === "absent") imports.pop();
    else record.status = status;
    expect(await checkStandardSkillPack(db, pack)).toEqual({ ok: false, code, missing: names });
    expect(calls).toHaveLength(status === "pending" ? 1 : 2);
    if (status !== "pending") expect(calls[1]!.params?.[3]).toEqual(names);
  });

  it.each([
    [{ status: "disabled" }, "SKILL_DISABLED"],
    [{ listing_disabled: true }, "SKILL_DISABLED"],
    [{ service_version: false }, "ADMIN_VERSION"],
    [{ audience: "organizations" }, "RESTRICTED_AUDIENCE"],
    [{ audience: null }, "PUBLICATION_UNCONFIRMED"],
    [{ from_pack: false }, "ORIGIN_UNCONFIRMED"],
  ] as const)("protects previous releases without a current receipt %j", async (patch, code) => {
    const { db, imports, catalog } = fixture();
    imports.pop();
    Object.assign(catalog[maau]!, patch);
    const health = await checkStandardSkillPack(db, pack);
    expect(health.code).toBe(code);
    expect(canRepairStandardSkillPack(health.code)).toBe(false);
  });

  it("permits a clean first import and a retry of a prior unmanaged pack", async () => {
    const fresh = fixture();
    fresh.imports.pop();
    fresh.catalog.splice(0);
    expect((await checkStandardSkillPack(fresh.db, pack)).code).toBe("IMPORT_MISSING");
    const prior = fixture();
    prior.record.status = "failed";
    Object.assign(prior.catalog[maau]!, { managed: false, audience: null });
    expect((await checkStandardSkillPack(prior.db, pack)).code).toBe("IMPORT_FAILED");
  });

  it.each(["1.5.2", pack.packVersion])("recognizes every entry of a receiptless legacy %s in manifest order", async version => {
    const { db, catalog, imports, calls } = legacyFixture(version);
    const entries = catalog.map(row => ({ skillId: row.id, versionId: row.version_id }));
    catalog.reverse();
    expect(await matchingLegacyPack(db, pack)).toEqual({ packId: pack.packId, packVersion: version, entries });
    expect(await checkStandardSkillPack(db, pack)).toEqual({ ok: false, code: "IMPORT_FAILED", missing: names });
    imports.pop();
    expect(await checkStandardSkillPack(db, pack)).toEqual({ ok: false, code: "IMPORT_MISSING", missing: names });
    const sql = calls[1]!.sql;
    expect(sql).toContain("ai_catalog_publications r WHERE r.kind='skill' AND r.entity_id=sk.id");
    expect(sql).toContain("ai_catalog_changes");
    expect(sql).toContain("l.scope<>'org-wide'");
    expect(sql).toContain("lower(sk.name)=ANY");
    expect(sql).toContain("i.pack_id=$5 OR i.result_json->'skillIds'");
  });

  it("uses each enabled pack's own size and rejects historical versions of other packs", async () => {
    const visual = enabledPlatformSkillPacks().find(p => p.packId === "standard-visual")!;
    const current = legacyFixture(visual.packVersion, visual.packId);
    current.imports.pop();
    expect(await matchingLegacyPack(current.db, visual)).toEqual({
      ...visual, entries: [{ skillId: "skill-0", versionId: "version-0" }],
    });
    const older = legacyFixture("1.0.1", visual.packId);
    older.imports.pop();
    expect(await matchingLegacyPack(older.db, visual)).toBeUndefined();
  });

  it.each([
    { status: "disabled" }, { service_version: false }, { name: "different" }, { published: false },
    { listing_disabled: true }, { managed: true }, { legacy_conflict: true }, { from_pack: true },
    { audience: "internal" }, { audience: "all" }, { files: {} }, { manifest: {} },
    { content_digest: "other" }, { semantic_label: "other" }, { version_id: null }, { stable_name: "other" },
  ])("rejects an entire legacy pack if a single entry is ineligible %j", async patch => {
    const { db, catalog } = legacyFixture();
    Object.assign(catalog[maau]!, patch);
    expect(await matchingLegacyPack(db, pack)).toBeUndefined();
    expect(canRepairStandardSkillPack((await checkStandardSkillPack(db, pack)).code)).toBe(false);
  });

  it("blocks incomplete, ambiguous, and older non-allowlisted packages", async () => {
    const { db, catalog } = legacyFixture();
    catalog.pop();
    expect(await matchingLegacyPack(db, pack)).toBeUndefined();
    catalog.push({ ...catalog[maau]!, id: "duplicate" });
    expect(await matchingLegacyPack(db, pack)).toBeUndefined();
    expect(await matchingLegacyPack(legacyFixture("1.5.1").db, pack)).toBeUndefined();
    const { db: unused, calls } = legacyFixture();
    expect(await matchingLegacyPack(unused, { ...pack, packVersion: "1.5.2" })).toBeUndefined();
    expect(calls).toHaveLength(0);
  });

  it.each([
    { metadata_only: true }, { payload_digest: "other" }, { pack_digest: "other" },
    { pack_version: "old" }, { result_json: null }, { id: "different-import" }, { administrator_id: "admin" },
  ])("rejects inconsistent import evidence %j", async patch => {
    const { db, record } = fixture();
    Object.assign(record, patch);
    expect(await checkStandardSkillPack(db, pack)).toEqual({ ok: false, code: "RECEIPT_INVALID", missing: names });
  });

  it.each(["skillIds", "versionIds"] as const)("does not skip missing or duplicate %s", async key => {
    const { db, result } = fixture();
    result[key][maau] = result[key][(maau + 1) % names.length]!;
    expect(await checkStandardSkillPack(db, pack)).toMatchObject({ ok: false, code: "RECEIPT_INVALID" });
    result[key].splice(maau, 1);
    expect(await checkStandardSkillPack(db, pack)).toMatchObject({ ok: false, code: "RECEIPT_INVALID" });
  });

  it.each([
    [{ stable_name: "wrong" }, "IDENTITY_MISMATCH"],
    [{ status: "disabled" }, "SKILL_DISABLED"],
    [{ version_id: null }, "VERSION_MISSING"],
    [{ version_id: "private-draft", service_version: false, published: false }, "ADMIN_VERSION"],
    [{ version_id: "new-release" }, "VERSION_CHANGED"],
    [{ name: "renamed" }, "NAME_CHANGED"],
    [{ published: false }, "UNPUBLISHED"],
    [{ managed: false }, "UNMANAGED"],
    [{ audience: null }, "PUBLICATION_UNCONFIRMED"],
    [{ audience: null, managed: false }, "PUBLICATION_MISSING"],
    [{ audience: "organizations" }, "RESTRICTED_AUDIENCE"],
    [{ targets: 1 }, "RESTRICTED_AUDIENCE"],
    [{ content_digest: "stale" }, "CONTENT_MISMATCH"],
    [{ manifest: {} }, "CONTENT_MISMATCH"],
    [{ files: {} }, "FILES_MISMATCH"],
  ] as const)("flags a single affected Skill without exposing catalog data %j", async (patch, code) => {
    const { db, catalog } = fixture();
    Object.assign(catalog[maau]!, patch);
    expect(await checkStandardSkillPack(db, pack)).toEqual({ ok: false, code, missing: ["maau-canvas"] });
  });

  it("reports every missing entry even with a previously successful import", async () => {
    const { db, catalog } = fixture();
    catalog.splice(0);
    expect(await checkStandardSkillPack(db, pack)).toEqual({ ok: false, code: "SKILL_MISSING", missing: names });
  });

  it("blocks mixed failures even if the first entry has a repairable publication gap", async () => {
    const { db, catalog } = fixture();
    Object.assign(catalog[0]!, { audience: null, targets: null, managed: false });
    expect(canRepairStandardSkillPack((await checkStandardSkillPack(db, pack)).code)).toBe(true);
    const mixed = fixture();
    Object.assign(mixed.catalog[0]!, { audience: null, targets: null, managed: false });
    Object.assign(mixed.catalog[1]!, { managed: false, audience: "organizations" });
    const health = await checkStandardSkillPack(mixed.db, pack);
    expect(health).toEqual({ ok: false, code: "RESTRICTED_AUDIENCE", missing: names.slice(0, 2) });
    expect(canRepairStandardSkillPack(health.code)).toBe(false);
    expect(canRepairStandardSkillPack("UNKNOWN")).toBe(false);
  });

  it("does not return database exception details", async () => {
    const { db } = fixture();
    db.withTenant = async () => { throw new Error("secret"); };
    expect(await checkStandardSkillPack(db, pack)).toEqual({ ok: false, code: "READ_FAILED", missing: names });
  });
});
