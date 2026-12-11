import { loadPinnedMethodFiles } from "./pinned-method-files";
import type { ContentSkillInstructionsPort } from "../../application/work-content/content-skill-runner";
import type { DatabasePort } from "../../application/ports/database.port";
import { toOrgId } from "../../domain/org-id";
import { workflowSkillVersion } from "../workflow/pg-skill-catalog-version-resolver";

export class PgContentSkillInstructions implements ContentSkillInstructionsPort {
  constructor(private readonly db: DatabasePort) {}

  skillInstructions(orgId: string, stableId: string, semanticVersion: string): Promise<string | null> {
    return this.db.withTenant(toOrgId(orgId), async session => {
      const version = await workflowSkillVersion(session, orgId, stableId, semanticVersion, true);
      if (!version) return null;
      const file = async (path: string) => {
        const { rows } = await session.query<{ content: Buffer }>(
          "SELECT content FROM skill_version_files WHERE org_id IS NULL AND version_id=$1 AND path=$2",
          [version.id, path],
        );
        return rows[0]?.content.toString("utf8") ?? null;
      };
      const root = await file("SKILL.md");
      return root?.trim() ? loadPinnedMethodFiles(root, `${stableId}@${semanticVersion}`, file) : root;
    });
  }
}
