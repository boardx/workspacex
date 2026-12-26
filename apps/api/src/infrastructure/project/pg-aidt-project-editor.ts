import { project } from "@repo/contracts";
import type { DatabasePort } from "../../application/ports/database.port";
import type { AidtProjectEdit, AidtProjectEditor } from "../../application/project/update-aidt-project";
import { guard } from "../../application/security/permission-filter";
import type { Principal } from "../../domain/principal";

export class PgAidtProjectEditor implements AidtProjectEditor {
  constructor(private readonly db: DatabasePort) {}

  update(actor: Principal, input: AidtProjectEdit) {
    const { projectId, courseTags } = input;
    const scope = [actor.orgId, projectId];
    return this.db.withTenant(actor.orgId, async s => {
      // Lock in the same order as group assignment. Recheck the profile and owner
      // after any concurrent general-purpose tag edit has released the project.
      const active = await s.query<{ name: string; aidt_cover: string | null }>(`
        SELECT p.name,gp.aidt_cover FROM projects p JOIN organizations o ON o.id=p.org_id
        JOIN general_projects gp ON gp.org_id=p.org_id AND gp.id=p.id
        WHERE p.org_id=$1 AND p.id=$2 AND p.kind='general' AND p.status='active' AND o.status='active'
        FOR NO KEY UPDATE OF p,gp FOR SHARE OF o`, scope);
      const current = active.rows[0];
      if (!current) return "not-found" as const;
      const owner = await s.query(`
        SELECT m.user_id FROM general_project_members m
        JOIN org_memberships o ON o.org_id=m.org_id AND o.user_id=m.user_id
        WHERE m.org_id=$1 AND m.project_id=$2 AND m.user_id=$3 AND m.role='owner'
        FOR SHARE OF m,o`, [...scope, actor.userId]);
      if (!owner.rows.length) return "not-found" as const;

      const existing = await s.query<{ tag: string }>(
        "SELECT tag FROM project_tags WHERE org_id=$1 AND project_id=$2 ORDER BY tag", scope,
      );
      const tags = existing.rows.map(row => row.tag);
      if (!tags.includes(project.PROJECT_CREATION_PROFILE_TAGS.aidt)) return "not-found" as const;
      const previous = tags.filter(project.isAidtCourseTag);
      const labels = courseTags === undefined ? project.readAidtCourseTags(previous) : [...new Set(courseTags)];
      if (tags.length - previous.length + labels.length > project.PROJECT_TAGS_MAX) return "tag-limit" as const;
      const next = courseTags === undefined ? previous : labels.map(project.encodeAidtCourseTag);
      const removed = previous.filter(tag => !next.includes(tag));
      const added = next.filter(tag => !previous.includes(tag));

      const name = input.name ?? current.name;
      const aidtCover = input.aidtCover === undefined ? current.aidt_cover : input.aidtCover;
      const renamed = name !== current.name;
      const coverChanged = aidtCover !== current.aidt_cover;
      if (renamed) await s.query(
        "UPDATE projects SET name=$3 WHERE org_id=$1 AND id=$2",
        [...scope, name],
      );
      if (coverChanged) await s.query(
        "UPDATE general_projects SET aidt_cover=$3 WHERE org_id=$1 AND id=$2",
        [...scope, aidtCover],
      );
      if (removed.length) await s.query(
        "DELETE FROM project_tags WHERE org_id=$1 AND project_id=$2 AND tag=ANY($3::text[])",
        [...scope, removed],
      );
      if (added.length) await s.query(
        "INSERT INTO project_tags(org_id,project_id,tag) SELECT $1,$2,unnest($3::text[])",
        [...scope, added],
      );
      // The projects trigger already updates recency when the name changed.
      if (!renamed && (coverChanged || removed.length || added.length)) {
        await s.query(`
          INSERT INTO project_list_recency(org_id,project_id,updated_at) VALUES ($1,$2,clock_timestamp())
          ON CONFLICT (project_id) DO UPDATE SET updated_at=EXCLUDED.updated_at`, scope);
      }
      return guard({ kind: "project", id: projectId }, { id: projectId, name, aidtCover, courseTags: labels });
    });
  }
}
