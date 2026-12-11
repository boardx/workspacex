import type { DatabasePort, TenantSession } from "../../application/ports/database.port";
import type { AssetFileRepository, AssetKind } from "../../application/asset/ports";
import type { OrgId } from "../../domain/org-id";

import { isSkillVisibleTo } from "../../domain/skill/visibility-scope";
import { SKILL_LISTING_JOIN, SKILL_VISIBILITY_COLUMNS, type SkillListingVisibility } from "../skill/wave2-skill-visibility";

interface SkillFileRow extends SkillListingVisibility {
  requester_team: string | null;
  version_id: string;
  semantic_label: string;
  content_digest: string;
  created_at: Date | string;
  path: string;
  content: Buffer;
  media_type: string;
  digest: string;
}

/** The caller's tenant transaction enforces RLS. Resolve authority, version and
 * bytes in one statement so concurrent withdrawal cannot split the decision. */
export async function readVisibleSkillFiles(session: TenantSession, skillId: string, versionId?: string, actorId?: string) {
  if (!actorId) return [];
  const result = await session.query<SkillFileRow>(
    `WITH visible AS (
       SELECT v.id,v.semantic_label,v.content_digest,v.created_at,${SKILL_VISIBILITY_COLUMNS},
              member.team_id AS requester_team
       FROM skills sk JOIN skill_versions v ON v.skill_id=sk.id
       JOIN org_memberships member ON member.org_id=current_setting('app.current_org',true) AND member.user_id=$3
       ${SKILL_LISTING_JOIN}
       WHERE sk.id=$1 AND sk.status='enabled' AND v.published AND ($2::text IS NULL OR v.id=$2)
         AND (ai_catalog_legacy_version_runnable('skill',sk.id,v.id) OR EXISTS (
           SELECT 1 FROM ai_catalog_publications p
           WHERE p.kind='skill' AND p.entity_id=sk.id AND p.version_id=v.id
             AND (v.manifest->'work' IS NULL OR ai_catalog_work_skill_is_verified(sk.id,v.id,v.content_digest))
         ))
       ORDER BY v.created_at DESC,v.id DESC LIMIT 1
     )
     SELECT v.id AS version_id,v.semantic_label,v.content_digest,v.created_at,
            v.visibility,v.owner_team_id,v.requester_team,f.path,f.content,f.media_type,f.digest
     FROM visible v JOIN skill_version_files f ON f.version_id=v.id ORDER BY f.path`,
    [skillId, versionId ?? null, actorId],
  );
  const scope = result.rows[0];
  return scope && isSkillVisibleTo({
    visibility: scope.visibility, ownerTeamId: scope.owner_team_id, requesterTeamId: scope.requester_team,
  }) ? result.rows : [];
}

/** Member-facing asset routes can inspect released Skill files. Platform writes
 * use the separately guarded catalog API. Other asset kinds retain their backend. */
export class PgAssetFileRepository implements AssetFileRepository {
  constructor(private readonly db: DatabasePort, private readonly fallback: AssetFileRepository) {}

  async getDirectory(orgId: OrgId, kind: AssetKind, assetId: string, actorId?: string) {
    if (kind !== "skill") return this.fallback.getDirectory(orgId, kind, assetId);
    const rows = await this.db.withTenant(orgId, s => readVisibleSkillFiles(s, assetId, undefined, actorId));
    if (!rows[0]) return null;
    return {
      rootFile: "SKILL.md",
      currentVersionId: rows[0].version_id,
      readOnly: true,
      entries: rows.map(row => ({ path: row.path, sizeBytes: row.content.length })),
    };
  }

  async readFile(orgId: OrgId, kind: AssetKind, assetId: string, path: string, actorId?: string) {
    if (kind !== "skill") return this.fallback.readFile(orgId, kind, assetId, path);
    const rows = await this.db.withTenant(orgId, s => readVisibleSkillFiles(s, assetId, undefined, actorId));
    const file = rows.find(row => row.path === path);
    return file ? { sizeBytes: file.content.length, body: Buffer.from(file.content).toString("utf8") } : null;
  }

  async writeFile(orgId: OrgId, kind: AssetKind, assetId: string, path: string, body: string) {
    return kind === "skill" ? null : this.fallback.writeFile(orgId, kind, assetId, path, body);
  }

  async deleteFile(orgId: OrgId, kind: AssetKind, assetId: string, path: string) {
    return kind === "skill" ? null : this.fallback.deleteFile(orgId, kind, assetId, path);
  }

  async renameFile(orgId: OrgId, kind: AssetKind, assetId: string, from: string, to: string) {
    return kind === "skill" ? null : this.fallback.renameFile(orgId, kind, assetId, from, to);
  }
}
