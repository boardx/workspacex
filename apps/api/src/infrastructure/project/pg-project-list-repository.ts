import { project } from "@repo/contracts";
import type { DatabasePort } from "../../application/ports/database.port";
import type {
  ListProjectsForActorQuery,
  ProjectListRepository,
  ProjectListRow,
} from "../../application/project/ports";
import type { ProjectKind } from "../../domain/project/create-project-rules";

interface ProjectListSqlRow {
  id: string;
  name: string;
  kind: ProjectKind;
  status: "active" | "archived";
  org_status: "active" | "disabled";
  updated_at: Date | null;
  tags: string[];
  members?: ProjectListRow["members"];
  aidt_cover?: string | null;
}

function toListRow(r: ProjectListSqlRow): ProjectListRow {
  return { id: r.id, name: r.name, kind: r.kind, status: r.status, orgStatus: r.org_status, updatedAt: r.updated_at, tags: r.tags, members: r.members, aidtCover: r.aidt_cover ?? undefined };
}

/** 每个容器的标签，作为相关子查询挂在两段 SELECT 上——不改动既有的 DISTINCT/JOIN 形状。 */
const TAGS_SUBSELECT =
  "COALESCE((SELECT array_agg(pt.tag ORDER BY pt.tag) FROM project_tags pt WHERE pt.project_id = p.id), '{}') AS tags";

export class PgProjectListRepository implements ProjectListRepository {
  constructor(private readonly db: DatabasePort) {}

  async listForActor(
    query: ListProjectsForActorQuery,
  ): Promise<readonly ProjectListRow[]> {
    return this.db.withTenant(query.orgId, async (s) => {
      // Ordinary project lists (including Home) do not fetch the embedded image at all.
      const cover = query.includeAidtCover ? `,
           CASE WHEN p.kind = 'general' AND EXISTS (
             SELECT 1 FROM project_tags marker
              WHERE marker.project_id = p.id AND marker.org_id = p.org_id AND marker.tag = $3
           ) THEN (
             SELECT gp.aidt_cover FROM general_projects gp
              WHERE gp.id = p.id AND gp.org_id = p.org_id
           ) END AS aidt_cover` : "";
      const memberResult = await s.query<ProjectListSqlRow>(
        `SELECT p.id, p.name, p.kind, p.status, recent.updated_at, o.status AS org_status, ${TAGS_SUBSELECT}${cover},
           (SELECT COALESCE(jsonb_agg(jsonb_build_object(
             'userId', member.user_id, 'displayName', COALESCE(NULLIF(c.display_name, ''), member.user_id),
             'avatarArtifactId', c.avatar_artifact_id) ORDER BY c.display_name, member.user_id), '[]'::jsonb)
            FROM (
              SELECT user_id FROM project_memberships WHERE project_id = p.id AND org_id = p.org_id AND p.kind = 'workshop'
              UNION
              SELECT user_id FROM general_project_members WHERE project_id = p.id AND org_id = p.org_id AND p.kind = 'general'
            ) member LEFT JOIN credentials c ON c.user_id = member.user_id) AS members
           FROM projects p
           JOIN organizations o ON o.id = p.org_id
           LEFT JOIN project_list_recency recent ON recent.project_id = p.id AND recent.org_id = p.org_id
          WHERE p.org_id = $2 AND (
            (p.kind = 'workshop' AND EXISTS (
              SELECT 1 FROM project_memberships pm
               WHERE pm.project_id = p.id AND pm.org_id = p.org_id AND pm.user_id = $1
            )) OR
            (p.kind = 'general' AND EXISTS (
              SELECT 1 FROM general_project_members gm
               WHERE gm.project_id = p.id AND gm.org_id = p.org_id AND gm.user_id = $1
            ))
          )
          ORDER BY p.id`,
        [query.actorId, query.orgId, ...(query.includeAidtCover ? [project.PROJECT_CREATION_PROFILE_TAGS.aidt] : [])],
      );

      return memberResult.rows.map(toListRow);
    });
  }
}
