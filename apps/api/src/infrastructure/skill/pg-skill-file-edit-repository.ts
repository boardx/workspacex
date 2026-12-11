/** Byte-preserving snapshots for the member-facing file editor. */
import { createHash } from "node:crypto";
import { SkillFileSnapshot } from "@repo/contracts/skill-file-edit";
import type { DatabasePort } from "../../application/ports/database.port";
import { SkillFileEditError, type SkillFileEditRepository, type SkillFileSnapshotValue } from "../../application/skill/edit-skill-files";
import { toOrgId } from "../../domain/org-id";
import { readVisibleSkillFiles } from "../asset/pg-asset-file-repository";
export class PgSkillFileEditRepository implements SkillFileEditRepository {
  constructor(private readonly db: DatabasePort) {}
  async read(input: Parameters<SkillFileEditRepository["read"]>[0]): Promise<SkillFileSnapshotValue | null> {
    return this.db.withTenant(toOrgId(input.orgId), async session => {
      const rows = await readVisibleSkillFiles(session, input.skillId, input.versionId, input.actorId);
      const version = rows[0];
      if (!version) return null;
      // Database collation must not change the canonical order returned by save.
      const files = rows.map(row => {
        const bytes = Buffer.from(row.content);
        if (createHash("sha256").update(bytes).digest("hex") !== row.digest) throw new SkillFileEditError("DEPENDENCY_UNAVAILABLE");
        return { path: row.path, contentBase64: bytes.toString("base64"), mediaType: row.media_type, digest: row.digest, sizeBytes: bytes.length };
      }).sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
      return SkillFileSnapshot.parse({ skillId: input.skillId, versionId: version.version_id, semanticLabel: version.semantic_label,
        contentDigest: version.content_digest, createdAt: new Date(version.created_at).toISOString(), readOnly: true, files });
    });
  }
  async append(_input: Parameters<SkillFileEditRepository["append"]>[0]): ReturnType<SkillFileEditRepository["append"]> {
    throw new SkillFileEditError("EDIT_READ_ONLY");
  }
}
