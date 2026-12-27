import { AidtGroupDetails } from "@repo/contracts/aidt-groups";
import type { AidtGroupRepository, GroupActor, GroupDetail, GroupRow, GroupTransaction } from "../../application/aidt-groups/ports";
import type { DatabasePort } from "../../application/ports/database.port";
import { guard } from "../../application/security/permission-filter";
import { sessionBoundDatabase } from "../db/session-bound-database";
import { PgIdentityRepository } from "../identity/pg-identity-repository";
import { PgNotificationCenter } from "../notifications/pg-notification-center";

type SummaryRow = {
  id: string; name: string; revision: number; updated_at: Date | string;
  details: unknown; completed_steps: number; reported: boolean; member_ids: string[]; creator_id: string | null;
};

export class PgAidtGroupRepository implements AidtGroupRepository {
  constructor(private readonly db: DatabasePort) {}

  inProject<T>(actor: GroupActor, write: boolean, run: (tx: GroupTransaction) => Promise<T>) {
    const { orgId, projectId, userId } = actor;
    const scope = [orgId, projectId];
    const ref = { kind: "project" as const, id: projectId };
    return this.db.withTenant(orgId, async s => {
      // Same lock order as project edits. Serialize group assignment and CAS within one project.
      const projects = await s.query<{ writable: boolean }>(`
        SELECT (p.status='active' AND o.status='active') AS writable
        FROM projects p JOIN organizations o ON o.id=p.org_id
        WHERE p.org_id=$1 AND p.id=$2 AND p.kind='general'
          AND EXISTS (SELECT 1 FROM project_tags t
                      WHERE t.org_id=p.org_id AND t.project_id=p.id AND t.tag='workspacex:aidt')
        FOR ${write ? "NO KEY UPDATE" : "SHARE"} OF p FOR SHARE OF o`, scope);
      // Hold both memberships until commit. Neither an org administrator nor an invitation
      // without an accepted project membership is entitled to view a group's work.
      const membership = await s.query<{aidt_admin: boolean}>(`
        SELECT m.aidt_admin FROM general_project_members m
        JOIN org_memberships o ON o.org_id=m.org_id AND o.user_id=m.user_id
        WHERE m.org_id=$1 AND m.project_id=$2 AND m.user_id=$3 FOR SHARE OF m,o`, [...scope, userId]);

      async function setCreator(groupId: string, creatorId: string) {
        await s.query(`INSERT INTO aidt_project_group_creators(org_id,project_id,group_id,user_id)
                       VALUES($1,$2,$3,$4)`, [...scope, groupId, creatorId]);
      }

      return run({
        identity: new PgIdentityRepository(this.db),
        project: membership.rows[0] && projects.rows[0]
          ? { ...projects.rows[0], aidtAdmin: membership.rows[0].aidt_admin } : null,

        async summaries(groupId) {
          // Keep inline images and unpublished workshop content out of every list query.
          const rows = await s.query<SummaryRow>(`
            SELECT g.id,g.name,g.details,g.revision,g.updated_at,g.completed_steps,g.reported,c.user_id AS creator_id,
              ARRAY(SELECT m.user_id FROM aidt_project_group_members m
                    WHERE m.org_id=g.org_id AND m.project_id=g.project_id AND m.group_id=g.id
                    ORDER BY m.user_id) AS member_ids
            FROM aidt_project_groups g
            LEFT JOIN aidt_project_group_creators c
              ON c.org_id=g.org_id AND c.project_id=g.project_id AND c.group_id=g.id
            WHERE g.org_id=$1 AND g.project_id=$2 AND ($3::text IS NULL OR g.id=$3)
            ORDER BY g.updated_at DESC,g.id`, [...scope, groupId ?? null]);
          return guard(ref, rows.rows.map((row): GroupRow => ({
            ...AidtGroupDetails.parse(row.details),
            id: row.id, name: row.name, revision: row.revision, updatedAt: new Date(row.updated_at).toISOString(),
            completedSteps: row.completed_steps, reported: row.reported, memberIds: row.member_ids, creatorId: row.creator_id,
          })));
        },

        async detail(groupId) {
          const rows = await s.query<GroupDetail>(`
            SELECT g.workshop,p.name AS "projectName",
              ARRAY(SELECT COALESCE(NULLIF(c.display_name,''),m.user_id)
                    FROM aidt_project_group_members m LEFT JOIN credentials c ON c.user_id=m.user_id
                    WHERE m.org_id=g.org_id AND m.project_id=g.project_id AND m.group_id=g.id
                    ORDER BY m.user_id) AS "memberNames"
            FROM aidt_project_groups g JOIN projects p ON p.org_id=g.org_id AND p.id=g.project_id
            WHERE g.org_id=$1 AND g.project_id=$2 AND g.id=$3`, [...scope, groupId]);
          if (!rows.rows[0]) throw new Error("Missing AIDT group in locked project");
          return guard(ref, rows.rows[0]);
        },

        async canDelegateAssignments(changedIds, allowSelf) {
          // This transaction already holds the project lock. Recheck removals as well as
          // additions, since validateMembers sees only the proposed roster.
          const targets = allowSelf ? changedIds.filter(id => id !== userId) : changedIds;
          if (!targets.length) return true;
          const ordinary = await s.query(`
            SELECT m.user_id FROM general_project_members m
            WHERE m.org_id=$1 AND m.project_id=$2 AND m.user_id=ANY($3::text[])
              AND m.role='collaborator' AND NOT m.aidt_admin
            FOR SHARE OF m`, [...scope, targets]);
          return ordinary.rows.length === targets.length;
        },

        async assignment(id) {
          const result = await s.query<{group_id: string}>(`
            SELECT group_id FROM aidt_project_group_members
            WHERE org_id=$1 AND project_id=$2 AND user_id=$3`, [...scope, id]);
          return result.rows[0]?.group_id ?? null;
        },

        async validateMembers(groupId, ids) {
          const rows = await s.query<{group_id: string | null}>(`
            SELECT a.group_id FROM general_project_members m
            JOIN org_memberships o ON o.org_id=m.org_id AND o.user_id=m.user_id
            LEFT JOIN aidt_project_group_members a
              ON a.org_id=m.org_id AND a.project_id=m.project_id AND a.user_id=m.user_id
            WHERE m.org_id=$1 AND m.project_id=$2 AND m.user_id=ANY($3::text[])
            FOR SHARE OF m,o`, [...scope, ids]);
          if (rows.rows.length !== ids.length) return "invalid";
          return rows.rows.some(row => row.group_id && row.group_id !== groupId) ? "conflict" : "ok";
        },

        async create(groupId, name, details) {
          await s.query(`INSERT INTO aidt_project_groups(org_id,project_id,id,name,details)
                         VALUES($1,$2,$3,$4,$5::jsonb)`, [...scope, groupId, name, JSON.stringify(details)]);
          await setCreator(groupId, userId);
        },

        setCreator,

        async setMembers(groupId, ids, change) {
          const params = [...scope, groupId, ids];
          if (change !== "create") {
            await s.query(`DELETE FROM aidt_project_group_members WHERE org_id=$1 AND project_id=$2
                           AND group_id=$3 AND NOT(user_id=ANY($4::text[]))`, params);
            await s.query(`UPDATE aidt_project_groups SET revision=revision+1,updated_at=clock_timestamp(),
                           name=COALESCE($4,name), details=COALESCE($5::jsonb,details)
                           WHERE org_id=$1 AND project_id=$2 AND id=$3`, [...scope, groupId,
              change === "members" ? null : change.name,
              change === "members" ? null : JSON.stringify(change.details)]);
          }
          // Only newly inserted assignments should produce receipts. Read the name
          // and revision after a possible rename, in the same locked transaction.
          const added = await s.query<{ user_id: string; project_name: string; group_name: string; revision: number }>(`
            WITH added AS (
              INSERT INTO aidt_project_group_members(org_id,project_id,group_id,user_id)
              SELECT $1,$2,$3,unnest($4::text[]) ON CONFLICT DO NOTHING
              RETURNING org_id,project_id,group_id,user_id
            )
            SELECT a.user_id,p.name AS project_name,g.name AS group_name,g.revision
            FROM added a
            JOIN aidt_project_groups g ON g.org_id=a.org_id AND g.project_id=a.project_id AND g.id=a.group_id
            JOIN projects p ON p.org_id=a.org_id AND p.id=a.project_id
            WHERE a.user_id <> $5`, [...params, userId]);
          const inbox = new PgNotificationCenter(sessionBoundDatabase(s, orgId));
          for (const row of added.rows) {
            await inbox.publish({
              orgId, userId: row.user_id, kind: "system", actionable: false,
              title: `你已加入小组「${row.group_name}」`,
              body: `打开 AIDT 项目「${row.project_name}」即可参与小组协作。`,
              sourceKey: `aidt-group-member-added:${groupId}:${row.revision}`,
            });
          }
        },

        async save(groupId, revision, workshop) {
          const result = await s.query(`
            UPDATE aidt_project_groups
            SET workshop=$5::jsonb,completed_steps=$6,reported=$7,revision=revision+1,updated_at=clock_timestamp()
            WHERE org_id=$1 AND project_id=$2 AND id=$3 AND revision=$4 RETURNING revision`,
            [...scope, groupId, revision, JSON.stringify(workshop),
              workshop.steps.filter(step => step.confirmed).length, workshop.report.confirmed]);
          return result.rows.length === 1;
        },
      });
    });
  }
}
