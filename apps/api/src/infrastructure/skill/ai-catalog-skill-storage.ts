/** Storage primitives for explicitly authorized catalog operations. Caller owns authorization and transaction. */
import { createHash, randomUUID } from "node:crypto";
import { manifestDigestOf } from "../../application/skill-import/import-skill-from-url";
import type { TenantSession } from "../../application/ports/database.port";
import { PLATFORM_ORG_ID } from "../../domain/org-id";

export interface CatalogSkillContent {
  name: string;
  stableName: string;
  description: string;
  content: string;
}
export type { PublishedSkillSnapshot } from "../../application/ai-catalog/storage-port";
import type { PublishedSkillSnapshot } from "../../application/ai-catalog/storage-port";

const digest = (text: string) =>
  createHash("sha256").update(text).digest("hex");

export async function createCatalogSkill(
  s: TenantSession,
  orgId: string,
  actorId: string,
  input: CatalogSkillContent,
) {
  const id = `skill-${randomUUID()}`;
  await s.query(
    `INSERT INTO skills(id,org_id,stable_name,name,status,creator_id,created_at,updated_at)
    VALUES($1,NULLIF($2::text,'org-platform'),$3,$4,'enabled',$5,now(),now())`,
    [id, orgId, input.stableName, input.name, actorId],
  );
  return appendCatalogSkillDraft(s, orgId, actorId, id, input);
}

export async function appendCatalogSkillDraft(
  s: TenantSession,
  orgId: string,
  actorId: string,
  id: string,
  input: CatalogSkillContent,
) {
  const found = await s.query(
    "SELECT id FROM skills WHERE id=$1 AND org_id IS NOT DISTINCT FROM NULLIF($2::text,'org-platform') FOR UPDATE",
    [id, orgId],
  );
  if (!found.rows.length) throw new Error("CATALOG_NOT_FOUND");
  const previous = (await s.query<{id:string;manifest:unknown}>(
    "SELECT id,manifest FROM skill_versions WHERE org_id IS NOT DISTINCT FROM NULLIF($1::text,'org-platform') AND skill_id=$2 ORDER BY created_at DESC,id DESC LIMIT 1",[orgId,id])).rows[0];
  const manifest = previous?.manifest ?? {};
  if(typeof manifest!=="object"||Array.isArray(manifest))throw new Error("CATALOG_VERSION_CONFLICT");
  const supporting = previous ? (await s.query<{path:string;digest:string}>(
    "SELECT path,digest FROM skill_version_files WHERE org_id IS NOT DISTINCT FROM NULLIF($1::text,'org-platform') AND version_id=$2 AND path <> 'SKILL.md' ORDER BY path",[orgId,previous.id])).rows : [];
  const rootDigest=digest(input.content);
  const contentDigest=supporting.length?manifestDigestOf([...supporting,{path:"SKILL.md",digest:rootDigest}]):rootDigest;
  const count = await s.query<{ n: string }>(
    "SELECT count(*)::text AS n FROM skill_versions WHERE skill_id=$1 AND org_id IS NOT DISTINCT FROM NULLIF($2::text,'org-platform')",
    [id, orgId],
  );
  const versionId = `skill-version-${randomUUID()}`;
  const semanticLabel = `v${Number(count.rows[0]?.n ?? 0) + 1}`;
  await s.query(
    `INSERT INTO skill_versions(id,org_id,skill_id,semantic_label,content_digest,manifest,creator_id,created_at,published)
    VALUES($1,NULLIF($2::text,'org-platform'),$3,$4,$5,$6::jsonb,$7,now(),false)`,
    [
      versionId,
      orgId,
      id,
      semanticLabel,
      contentDigest,
      JSON.stringify({ ...manifest, description: input.description, catalogName:input.name }),
      actorId,
    ],
  );
  await s.query(
    `INSERT INTO skill_version_files(org_id,version_id,path,content,media_type,digest)
    VALUES(NULLIF($1::text,'org-platform'),$2,'SKILL.md',$3,'text/markdown',$4)`,
    [orgId, versionId, Buffer.from(input.content), digest(input.content)],
  );
  if(previous)await s.query(`INSERT INTO skill_version_files(org_id,version_id,path,content,media_type,digest)
    SELECT org_id,$3,path,content,media_type,digest FROM skill_version_files WHERE org_id IS NOT DISTINCT FROM NULLIF($1::text,'org-platform') AND version_id=$2 AND path <> 'SKILL.md'`,[orgId,previous.id,versionId]);
  return { id, versionId };
}

/** Load only a published, enabled platform original, under its explicit platform transaction. */
export async function readPublishedCatalogSkill(
  s: TenantSession,
  id: string,
  versionId: string,
): Promise<PublishedSkillSnapshot | null> {
  const found = await s.query<{
    id: string;
    name: string;
    stable_name: string;
    semantic_label: string;
    content_digest: string;
    manifest: unknown;
    directly_available: boolean;
  }>(
    `SELECT sk.id,sk.name,sk.stable_name,v.semantic_label,v.content_digest,v.manifest,
           (v.manifest->'work' IS NULL OR ai_catalog_work_skill_is_verified(v.skill_id, v.id, v.content_digest)) AS directly_available
    FROM skills sk JOIN skill_versions v ON v.skill_id=sk.id AND v.org_id IS NOT DISTINCT FROM sk.org_id
    WHERE sk.org_id IS NOT DISTINCT FROM NULLIF($1::text,'org-platform') AND sk.id=$2 AND v.id=$3 AND sk.status='enabled' AND v.published`,
    [PLATFORM_ORG_ID, id, versionId],
  );
  const row = found.rows[0];
  if (!row) return null;
  const files = await s.query<{
    path: string;
    content: Buffer;
    media_type: string;
    digest: string;
  }>(
    "SELECT path,content,media_type,digest FROM skill_version_files WHERE org_id IS NOT DISTINCT FROM NULLIF($1::text,'org-platform') AND version_id=$2 ORDER BY path",
    [PLATFORM_ORG_ID, versionId],
  );
  return {
    id,
    versionId,
    name: typeof (row.manifest as {catalogName?:unknown})?.catalogName === "string" ? (row.manifest as {catalogName:string}).catalogName : row.name,
    stableName: row.stable_name,
    semanticLabel: row.semantic_label,
    digest: row.content_digest,
    manifest: row.manifest,
    directlyAvailable: row.directly_available,
    files: files.rows.map((f) => ({
      path: f.path,
      content: f.content,
      mediaType: f.media_type,
      digest: f.digest,
    })),
  };
}

export async function publishCatalogSkill(
  s: TenantSession,
  orgId: string,
  id: string,
  versionId: string,
) {
  const found = await s.query<{ published: boolean }>(
    "SELECT published FROM skill_versions WHERE org_id IS NOT DISTINCT FROM NULLIF($1::text,'org-platform') AND skill_id=$2 AND id=$3",
    [orgId, id, versionId],
  );
  if (!found.rows.length) throw new Error("CATALOG_NOT_FOUND");
  if (!found.rows[0]!.published) await s.query("SELECT wave2_publish_skill_version($1,$2)", [
    orgId,
    versionId,
  ]);
  const updated = await s.query<{ name: string }>(
    "UPDATE skills SET name=COALESCE((SELECT manifest->>'catalogName' FROM skill_versions WHERE id=$3 AND org_id IS NOT DISTINCT FROM NULLIF($1::text,'org-platform')),name),updated_at=now() WHERE org_id IS NOT DISTINCT FROM NULLIF($1::text,'org-platform') AND id=$2 RETURNING name",
    [orgId, id, versionId],
  );
  if (orgId !== PLATFORM_ORG_ID) {
    const catalogName = updated.rows[0]?.name;
    if (catalogName === undefined) throw new Error("CATALOG_NOT_FOUND");
    const existing = await s.query<{ id: string; org_id: string; kind: string }>(
      "SELECT id, org_id, kind FROM capability_listings WHERE id = $1 OR (org_id = $2 AND kind = 'skill' AND name = $3)",
      [id, orgId, catalogName],
    );
    const hasSameListing = existing.rows.some(
      (r) => r.id === id && r.org_id === orgId && r.kind === "skill",
    );
    const hasConflict = existing.rows.some(
      (r) =>
        (r.id === id && (r.org_id !== orgId || r.kind !== "skill")) ||
        (r.id !== id && r.org_id === orgId && r.kind === "skill"),
    );
    if (hasConflict) throw new Error("CATALOG_NAME_CONFLICT");
    if (hasSameListing) {
      await s.query(
        "UPDATE capability_listings SET name = $3 WHERE id = $1 AND org_id = $2 AND kind = 'skill'",
        [id, orgId, catalogName],
      );
    } else {
      await s.query(
        "INSERT INTO capability_listings (id, org_id, kind, name, scope, owner_team_id, enabled, endpoint) VALUES ($1, $2, 'skill', $3, 'org-wide', NULL, true, NULL)",
        [id, orgId, catalogName],
      );
    }
  }
}

export async function disableCatalogSkill(
  s: TenantSession,
  orgId: string,
  id: string,
) {
  const found = await s.query(
    "UPDATE skills SET status='disabled',updated_at=now() WHERE org_id IS NOT DISTINCT FROM NULLIF($1::text,'org-platform') AND id=$2 RETURNING id",
    [orgId, id],
  );
  if (!found.rows.length) throw new Error("CATALOG_NOT_FOUND");
}
