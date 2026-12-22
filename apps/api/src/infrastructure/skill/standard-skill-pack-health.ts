import { isDeepStrictEqual } from "node:util";
import { wave2Runtime } from "@repo/contracts";
import type { DatabasePort } from "../../application/ports/database.port";
import { PLATFORM_ORG_ID, toOrgId } from "../../domain/org-id";
import {
  importPayloadDigest, skillContentDigest, verifySkillStarterPack, type SkillStarterPack,
} from "../../domain/skill/starter-pack";
import { SERVICE_ACTOR_ID } from "./ensure-platform-skill-catalog";
import { enabledPlatformSkillPacks, standardPackKey, standardPackRoot } from "./ensure-standard-skill-packs";
import { FileSkillStarterPackSource } from "./file-skill-starter-pack-source";

type Health = { ok: boolean; code: string; missing: readonly string[] };
type Pack = { packId: string; packVersion: string };
type LegacyPack = Pack & { entries: readonly { skillId: string; versionId: string }[] };
type ImportRow = {
  id: string;
  administrator_id: string;
  status: string;
  pack_id: string;
  pack_version: string;
  pack_digest: string | null;
  payload_digest: string;
  metadata_only: boolean;
  result_json: unknown;
};
type CatalogRow = {
  id: string;
  stable_name: string;
  name: string;
  status: string;
  version_id: string | null;
  semantic_label: string | null;
  service_version: boolean | null;
  from_pack: boolean;
  legacy_conflict: boolean;
  listing_disabled: boolean;
  published: boolean | null;
  content_digest: string | null;
  manifest: unknown;
  files: unknown;
  managed: boolean;
  audience: string | null;
  targets: number | null;
};

/** Only a missing import or an incomplete publication can be retried by the operator. */
export function canRepairStandardSkillPack(code: string): boolean {
  return code === "IMPORT_MISSING" || code === "IMPORT_FAILED" ||
    code === "UNMANAGED" || code === "PUBLICATION_MISSING";
}

function protectedState(row: CatalogRow, skill: SkillStarterPack["skills"][number]) {
  if (row.status !== "enabled" || row.listing_disabled) return "SKILL_DISABLED";
  if (!row.version_id) return "VERSION_MISSING";
  if (!row.service_version) return "ADMIN_VERSION";
  if (row.name !== skill.name) return "NAME_CHANGED";
  if (!row.published) return "UNPUBLISHED";
  // First-time seeding inserts management and release records in the same transaction.
  // A managed entry without its release could have been withdrawn. Never republish it.
  if (row.managed && row.audience === null) return "PUBLICATION_UNCONFIRMED";
  if (row.audience !== null && (row.audience !== "all" || row.targets !== 0)) return "RESTRICTED_AUDIENCE";
  return null;
}

function contentIssue(row: CatalogRow, skill: SkillStarterPack["skills"][number]) {
  if (row.content_digest !== skillContentDigest(skill) || !isDeepStrictEqual(row.manifest, skill.manifest)) {
    return "CONTENT_MISMATCH";
  }
  const files = Object.fromEntries(skill.files.map(file => [file.path, [file.mediaType, file.digest]]));
  return isDeepStrictEqual(row.files, files) ? null : "FILES_MISMATCH";
}

function issue(row: CatalogRow | undefined, skill: SkillStarterPack["skills"][number], versionId: string) {
  if (!row) return "SKILL_MISSING";
  if (row.stable_name !== skill.stableName) return "IDENTITY_MISMATCH";
  const blocked = protectedState(row, skill);
  if (blocked) return blocked;
  if (row.version_id !== versionId) return "VERSION_CHANGED";
  if (!row.from_pack) return "ORIGIN_UNCONFIRMED";
  const mismatch = contentIssue(row, skill);
  if (mismatch) return mismatch;
  if (row.audience === null) return "PUBLICATION_MISSING";
  if (!row.managed) return "UNMANAGED";
  return null;
}

// Only called after validating every row's identity, ownership, enabled and published state.
// Never reconstruct lineage from names alone, a partial pack or a mix of releases.
async function identifyLegacyPack(current: SkillStarterPack, rows: CatalogRow[]): Promise<LegacyPack | undefined> {
  if (rows.length !== current.skills.length || rows.some(row => row.from_pack || row.managed ||
      row.audience !== null || row.legacy_conflict !== false)) return;
  const byName = new Map(rows.map(row => [row.stable_name, row]));
  const match = ({ packId, packVersion, skills }: SkillStarterPack): LegacyPack | undefined => {
    if (skills.length !== rows.length) return;
    const entries: LegacyPack["entries"][number][] = [];
    for (const skill of skills) {
      const row = byName.get(skill.stableName);
      if (!row?.version_id || !row.id || row.name !== skill.name ||
          row.semantic_label !== skill.semanticVersion || contentIssue(row, skill)) return;
      entries.push({ skillId: row.id, versionId: row.version_id });
    }
    return { packId, packVersion, entries };
  };
  const exact = match(current);
  if (exact || current.packId !== "standard-methods" || current.packVersion !== "1.5.3") return exact;
  const previous = { packId: current.packId, packVersion: "1.5.2" };
  const raw = await new FileSkillStarterPackSource(standardPackRoot()).load(previous.packId, previous.packVersion);
  return raw ? match(verifySkillStarterPack(raw, previous)) : undefined;
}

export async function matchingLegacyPack(db: DatabasePort, pack: Pack): Promise<LegacyPack | undefined> {
  return (await inspectStandardSkillPack(db, pack, true)).legacy;
}

/** A successful import can be replayed even if its catalog publication was never committed.
 * Read back the latest version as the Skill directory does, without opening up a draft,
 * enabling a disabled skill, or reporting private data from a replacement version. */
export async function checkStandardSkillPack(db: DatabasePort, pack: Pack): Promise<Health> {
  const { ok, code, missing } = await inspectStandardSkillPack(db, pack);
  return { ok, code, missing };
}

async function inspectStandardSkillPack(db: DatabasePort, pack: Pack, lockRows = false): Promise<Health & { legacy?: LegacyPack }> {
  const shipped = enabledPlatformSkillPacks().find(p => p.packId === pack.packId && p.packVersion === pack.packVersion);
  if (!shipped) return { ok: false, code: "PACK_NOT_SHIPPED", missing: [] };
  let manifest: SkillStarterPack;
  try {
    const source = new FileSkillStarterPackSource(standardPackRoot());
    const raw = await source.load(shipped.packId, shipped.packVersion);
    if (!raw) return { ok: false, code: "PACK_UNAVAILABLE", missing: [] };
    manifest = verifySkillStarterPack(raw, shipped);
  } catch {
    return { ok: false, code: "PACK_INVALID", missing: [] };
  }

  const failed = (code: string): Health => ({
    ok: false, code, missing: manifest.skills.map(skill => skill.stableName),
  });
  try {
    return await db.withTenant(toOrgId(PLATFORM_ORG_ID), async session => {
      const { rows: [record] } = await session.query<ImportRow>(
        `SELECT id, administrator_id, status, pack_id, pack_version, pack_digest, payload_digest, metadata_only, result_json
           FROM starter_pack_imports WHERE org_id = $1 AND idempotency_key = $2`,
        [PLATFORM_ORG_ID, standardPackKey(shipped)],
      );
      if (record?.status === "pending") return failed("IMPORT_PENDING");
      if (record && (record.administrator_id !== SERVICE_ACTOR_ID || record.metadata_only !== false ||
          record.pack_id !== shipped.packId || (record.pack_digest !== null && record.pack_digest !== manifest.packDigest) ||
          record.pack_version !== shipped.packVersion || record.payload_digest !== importPayloadDigest(shipped))) {
        return failed("RECEIPT_INVALID");
      }
      let receipt;
      if (record && record.status !== "failed") {
        const parsed = wave2Runtime.SkillStarterImportResult.safeParse(record.result_json);
        if (!parsed.success || record.status !== "succeeded" || record.pack_digest !== manifest.packDigest) {
          return failed("RECEIPT_INVALID");
        }
        receipt = parsed.data;
        const complete = (ids: string[]) => ids.length === manifest.skills.length &&
          new Set(ids).size === ids.length && ids.every(id => id.trim().length > 0);
        if (receipt.importId !== record.id || receipt.packId !== shipped.packId ||
            receipt.packVersion !== shipped.packVersion || receipt.packDigest !== manifest.packDigest ||
            !complete(receipt.skillIds) || !complete(receipt.versionIds)) return failed("RECEIPT_INVALID");
      }

      // One bounded query for the whole pack. Hash stored bytes in PostgreSQL rather than
      // trusting the recorded digest alone. Neither the files nor any version IDs are logged.
      const { rows } = await session.query<CatalogRow>(
        `SELECT sk.id, sk.stable_name, sk.name, sk.status, v.id AS version_id, v.semantic_label,
                (sk.creator_id = $3 AND v.creator_id = $3) AS service_version, v.published, v.content_digest, v.manifest,
                EXISTS (SELECT 1 FROM capability_listings l WHERE l.org_id=$1 AND l.id=sk.id
                         AND l.kind='skill' AND NOT l.enabled) AS listing_disabled,
                EXISTS (SELECT 1 FROM starter_pack_imports i WHERE i.org_id=$1 AND i.pack_id=$5
                         AND i.administrator_id=$3 AND i.status='succeeded' AND NOT i.metadata_only
                         AND i.result_json->'skillIds' @> to_jsonb(sk.id)
                         AND i.result_json->'versionIds' @> to_jsonb(v.id)) AS from_pack,
                EXISTS (SELECT 1 FROM ai_catalog_managed m WHERE m.kind='skill' AND m.entity_id=sk.id) AS managed,
                (cardinality($4::text[]) > 0 AND EXISTS (
                   SELECT 1 FROM ai_catalog_publications r WHERE r.kind='skill' AND r.entity_id=sk.id
                   UNION ALL SELECT 1 FROM ai_catalog_changes c WHERE c.org_id=$1 AND c.kind='skill' AND c.entity_id=sk.id
                   UNION ALL SELECT 1 FROM starter_pack_imports i WHERE i.org_id=$1 AND i.status='succeeded'
                     AND (i.pack_id=$5 OR i.result_json->'skillIds' @> to_jsonb(sk.id)
                         OR i.result_json->'versionIds' @> to_jsonb(v.id))
                   UNION ALL SELECT 1 FROM capability_listings l WHERE l.org_id=$1 AND l.kind='skill'
                     AND ((l.id=sk.id AND (l.name<>sk.name OR l.scope<>'org-wide' OR l.owner_team_id IS NOT NULL))
                       OR (l.id<>sk.id AND lower(l.name)=lower(sk.name)))
                )) AS legacy_conflict,
                p.audience, cardinality(p.target_org_ids) AS targets,
                (SELECT jsonb_object_agg(f.path, jsonb_build_array(f.media_type,
                          CASE WHEN f.digest=encode(sha256(f.content),'hex') THEN f.digest END))
                   FROM skill_version_files f WHERE f.org_id IS NULL AND f.version_id=v.id) AS files
           FROM skills sk
           LEFT JOIN LATERAL (
             SELECT id, creator_id, published, content_digest, manifest, semantic_label FROM skill_versions
              WHERE org_id IS NULL AND skill_id=sk.id ORDER BY created_at DESC, id DESC LIMIT 1
           ) v ON true
           LEFT JOIN ai_catalog_publications p
             ON p.kind='skill' AND p.publisher_org_id=$1 AND p.entity_id=sk.id AND p.version_id=v.id
          WHERE sk.org_id IS NULL AND (sk.id=ANY($2::text[]) OR sk.stable_name=ANY($4::text[])
                                        OR lower(sk.name)=ANY($6::text[]))
          ${lockRows ? "FOR UPDATE OF sk" : ""}`,
        [PLATFORM_ORG_ID, receipt?.skillIds ?? [], SERVICE_ACTOR_ID,
          receipt ? [] : manifest.skills.map(s => s.stableName), shipped.packId,
          receipt ? [] : manifest.skills.map(s => s.name.toLocaleLowerCase())],
      );
      if (!receipt) {
        // The importer can re-enable a previous release. Check historical entries before
        // allowing a retry, even when this particular pack version has no receipt yet.
        const seen = new Set<string>();
        for (const row of rows) {
          const skill = manifest.skills.find(s => s.stableName === row.stable_name);
          if (!skill || seen.has(row.stable_name)) return failed("IDENTITY_MISMATCH");
          seen.add(row.stable_name);
          const blocked = protectedState(row, skill);
          if (blocked) return failed(blocked);
        }
        const retry = failed(record ? "IMPORT_FAILED" : "IMPORT_MISSING");
        if (rows.every(row => row.from_pack)) return retry;
        const legacy = await identifyLegacyPack(manifest, rows);
        return legacy ? { ...retry, legacy } : failed("ORIGIN_UNCONFIRMED");
      }
      const byId = new Map(rows.map(row => [row.id, row]));
      const missing: string[] = [];
      let code = "OK";
      for (const [index, skill] of manifest.skills.entries()) {
        const problem = issue(byId.get(receipt.skillIds[index]!), skill, receipt.versionIds[index]!);
        if (!problem) continue;
        // A single protected row blocks the whole pack, regardless of manifest order.
        if (!missing.length || (canRepairStandardSkillPack(code) && !canRepairStandardSkillPack(problem))) {
          code = problem;
        }
        missing.push(skill.stableName);
      }
      return { ok: missing.length === 0, code, missing };
    });
  } catch {
    return failed("READ_FAILED");
  }
}
