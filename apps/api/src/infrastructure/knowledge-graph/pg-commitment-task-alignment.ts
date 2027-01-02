/**
 * PB15（issue #8965，M2 · P0）—— `CommitmentTaskAlignmentPort` 的 Postgres 实现。
 *
 * 纪律：
 *   1. 看板任务读取**唯一复用** `TaskRepository.listVisibleWithin`（与 `getMyToday` 同一仓储方法），
 *      并用 `guard({ kind: "project", id: projectId }, rows)` 包装；
 *   2. 个人空间承诺与 `kg_personal_commitment_task_links` 均设置 `app.current_user_id` 触发本人私有 RLS，
 *      并用 `guard(personalSpaceRef(userId), ...)` 包装；
 *   3. `updateClaimEventInterval` 只调 `SECURITY DEFINER` 函数 `kg_set_claim_event_interval`，绝不写 `tasks` 表。
 */
import type { contextPack as CP, knowledgeGraph as KG } from "@repo/contracts";
import type { z } from "zod";
import type { TaskRepository } from "../../application/board/ports";
import type {
  CommitmentClaimRecord,
  CommitmentTaskAlignmentPort,
  ProjectBoardAccess,
  StoredCommitmentTaskLink,
} from "../../application/knowledge-graph/align-personal-commitments";
import { KgHumanActionError } from "../../application/knowledge-graph/ports";
import type { DatabasePort, TenantSession } from "../../application/ports/database.port";
import { guard, type Guarded } from "../../application/security/permission-filter";
import type { RawTaskRow } from "../../domain/board/card-render";
import type { OrgId } from "../../domain/org-id";
import { personalSpaceRef } from "./pg-knowledge-read";

interface CommitmentClaimSqlRow {
  readonly id: string;
  readonly claim_kind: "todo" | "decision";
  readonly statement: string;
  readonly status: z.infer<typeof CP.ClaimStatus>;
  readonly due_at: Date | null;
  readonly event_start_at: Date | null;
  readonly event_end_at: Date | null;
  readonly valid_from: Date | null;
  readonly valid_to: Date | null;
  readonly todo_state: KG.KgTodoStatus | null;
  readonly derived_from: string | null;
}

function mapClaimRow(
  r: CommitmentClaimSqlRow,
  projectId: string | null,
): CommitmentClaimRecord {
  return {
    id: r.id,
    projectId,
    kind: r.claim_kind,
    statement: r.statement,
    status: r.status,
    dueAt: r.due_at?.toISOString() ?? null,
    eventStartAt: r.event_start_at?.toISOString() ?? null,
    eventEndAt: r.event_end_at?.toISOString() ?? null,
    validFrom: r.valid_from?.toISOString() ?? null,
    validUntil: r.valid_to?.toISOString() ?? null,
    todoStatus: r.todo_state,
    derivedFromClaimId: r.derived_from,
  };
}

function mapDbActionError(e: unknown): never {
  const msg = typeof (e as { message?: unknown })?.message === "string"
    ? ((e as { message: string }).message)
    : "";
  if (msg.startsWith("KG_CLAIM_NOT_FOUND")) {
    throw new KgHumanActionError("KG_CLAIM_NOT_FOUND");
  }
  if (msg.startsWith("KG_ACTOR_NOT_HUMAN")) {
    throw new KgHumanActionError("KG_ACTOR_NOT_HUMAN");
  }
  if (msg.startsWith("KG_ORG_FROZEN")) {
    throw new KgHumanActionError("KG_ORG_FROZEN");
  }
  if (msg.startsWith("KG_INVALID_REQUEST")) {
    throw new KgHumanActionError("KG_INVALID_REQUEST");
  }
  throw e;
}

export class PgCommitmentTaskAlignment implements CommitmentTaskAlignmentPort {
  constructor(
    private readonly db: DatabasePort,
    private readonly tasks: TaskRepository,
  ) {}

  private inUserTenant<T>(
    orgId: OrgId,
    userId: string,
    fn: (s: TenantSession) => Promise<T>,
  ): Promise<T> {
    return this.db.withTenant(orgId, async (s) => {
      await s.query("SELECT set_config('app.current_user_id', $1, true)", [userId]);
      return fn(s);
    });
  }

  async readPersonalCommitments(
    orgId: OrgId,
    userId: string,
  ): Promise<Guarded<readonly CommitmentClaimRecord[]>> {
    const rows = await this.inUserTenant(orgId, userId, async (s) => {
      const r = await s.query<CommitmentClaimSqlRow>(
        `SELECT c.id,
                c.claim_kind,
                c.statement,
                c.status,
                c.due_at,
                c.event_start_at,
                c.event_end_at,
                c.valid_from,
                c.valid_to,
                c.todo_state,
                (SELECT e.dst_id
                   FROM ontology_edges e
                  WHERE e.org_id = c.org_id AND e.src_kind = 'claim' AND e.src_id = c.id
                    AND e.dst_kind = 'claim' AND e.relation = 'derived_from' AND e.status = 'active'
                  LIMIT 1) AS derived_from
           FROM claims c
          WHERE c.org_id = $1
            AND c.revoked_at IS NULL
            AND c.status <> 'superseded'
            AND c.claim_kind IN ('todo', 'decision')
            AND (
              (c.scope_kind = 'personal' AND c.scope_id = $2)
              OR (
                c.scope_kind = 'chat_session'
                AND EXISTS (
                  SELECT 1 FROM chat_threads t
                   WHERE t.org_id = c.org_id AND t.id = c.scope_id
                     AND t.project_id IS NULL AND t.created_by = $2 AND NOT t.archived
                )
                AND NOT EXISTS (
                  SELECT 1 FROM ontology_edges d
                    JOIN claims l1 ON l1.org_id = d.org_id AND l1.id = d.src_id
                   WHERE d.org_id = c.org_id AND d.dst_kind = 'claim' AND d.dst_id = c.id
                     AND d.relation = 'derived_from' AND d.status = 'active'
                     AND l1.scope_kind = 'personal' AND l1.scope_id = $2
                     AND l1.revoked_at IS NULL AND l1.status <> 'superseded'
                )
              )
            )
          ORDER BY c.created_at ASC, c.id ASC`,
        [orgId, userId],
      );
      return r.rows.map((row) => mapClaimRow(row, null));
    });
    return guard(personalSpaceRef(userId), rows);
  }

  async readProjectCommitments(
    orgId: OrgId,
    userId: string,
    projectId: string,
  ): Promise<Guarded<readonly CommitmentClaimRecord[]>> {
    const rows = await this.inUserTenant(orgId, userId, async (s) => {
      const r = await s.query<CommitmentClaimSqlRow>(
        `WITH plenary_threads AS (
           SELECT id FROM chat_threads
            WHERE org_id = $1 AND project_id = $2 AND visibility_scope = 'plenary' AND NOT archived
         )
         SELECT c.id,
                c.claim_kind,
                c.statement,
                c.status,
                c.due_at,
                c.event_start_at,
                c.event_end_at,
                c.valid_from,
                c.valid_to,
                c.todo_state,
                (SELECT e.dst_id
                   FROM ontology_edges e
                  WHERE e.org_id = c.org_id AND e.src_kind = 'claim' AND e.src_id = c.id
                    AND e.dst_kind = 'claim' AND e.relation = 'derived_from' AND e.status = 'active'
                  LIMIT 1) AS derived_from
           FROM claims c
          WHERE c.org_id = $1
            AND c.revoked_at IS NULL
            AND c.status <> 'superseded'
            AND c.claim_kind IN ('todo', 'decision')
            AND (
              (c.scope_kind = 'project' AND c.scope_id = $2)
              OR (
                c.scope_kind = 'chat_session'
                AND c.scope_id IN (SELECT id FROM plenary_threads)
                AND NOT EXISTS (
                  SELECT 1 FROM ontology_edges d
                    JOIN claims pc ON pc.org_id = d.org_id AND pc.id = d.src_id
                   WHERE d.org_id = c.org_id AND d.dst_kind = 'claim' AND d.dst_id = c.id
                     AND d.relation = 'derived_from' AND d.status = 'active'
                     AND pc.scope_kind = 'project' AND pc.scope_id = $2
                     AND pc.revoked_at IS NULL AND pc.status <> 'superseded'
                )
              )
            )
          ORDER BY c.created_at ASC, c.id ASC`,
        [orgId, projectId],
      );
      return r.rows.map((row) => mapClaimRow(row, projectId));
    });
    return guard({ kind: "project", id: projectId }, rows);
  }

  async readVisibleProjectTasks(
    orgId: OrgId,
    userId: string,
    projectId: string,
    boardAccess: ProjectBoardAccess,
  ): Promise<Guarded<readonly RawTaskRow[]>> {
    const rows = await this.inUserTenant(orgId, userId, (session) =>
      this.tasks.listVisibleWithin(session, {
        orgId,
        userId,
        projectIds: [projectId],
        role: boardAccess.role,
        groupId: boardAccess.groupId,
      }),
    );
    return guard({ kind: "project", id: projectId }, rows);
  }

  async readTaskLinks(
    orgId: OrgId,
    userId: string,
  ): Promise<Guarded<ReadonlyMap<string, StoredCommitmentTaskLink>>> {
    const map = await this.inUserTenant(orgId, userId, async (s) => {
      const r = await s.query<{ claim_id: string; project_id: string; task_id: string }>(
        `SELECT claim_id, project_id, task_id
           FROM kg_personal_commitment_task_links
          WHERE org_id = $1 AND user_id = $2`,
        [orgId, userId],
      );
      return new Map<string, StoredCommitmentTaskLink>(
        r.rows.map((row) => [
          row.claim_id,
          { taskId: row.task_id, projectId: row.project_id },
        ]),
      );
    });
    return guard(personalSpaceRef(userId), map);
  }

  async upsertTaskLink(
    orgId: OrgId,
    userId: string,
    entry: {
      readonly claimId: string;
      readonly projectId: string;
      readonly taskId: string;
    },
  ): Promise<void> {
    await this.inUserTenant(orgId, userId, async (s) => {
      await s.query(
        `INSERT INTO kg_personal_commitment_task_links (org_id, user_id, claim_id, project_id, task_id, updated_at)
         VALUES ($1, $2, $3, $4, $5, now())
         ON CONFLICT (org_id, user_id, claim_id)
         DO UPDATE SET project_id = EXCLUDED.project_id,
                       task_id    = EXCLUDED.task_id,
                       updated_at = now()`,
        [orgId, userId, entry.claimId, entry.projectId, entry.taskId],
      );
    });
  }

  async deleteTaskLink(
    orgId: OrgId,
    userId: string,
    claimId: string,
  ): Promise<void> {
    await this.inUserTenant(orgId, userId, async (s) => {
      await s.query(
        `DELETE FROM kg_personal_commitment_task_links
          WHERE org_id = $1 AND user_id = $2 AND claim_id = $3`,
        [orgId, userId, claimId],
      );
    });
  }

  async updateClaimEventInterval(
    orgId: OrgId,
    userId: string,
    input: {
      readonly actionId: string;
      readonly claimId: string;
      readonly eventStartAt: string | null;
      readonly eventEndAt: string | null;
      readonly dueAt?: string | null;
    },
  ): Promise<KG.KgClaimEventIntervalResult> {
    try {
      return await this.inUserTenant(orgId, userId, async (s) => {
        const payload: Record<string, unknown> = {
          action_id: input.actionId,
          claim_id: input.claimId,
          event_start_at: input.eventStartAt,
          event_end_at: input.eventEndAt,
        };
        if (input.dueAt !== undefined) {
          payload.due_at = input.dueAt;
        }
        const r = await s.query<{
          out: {
            claim_id: string;
            event_start_at: string | null;
            event_end_at: string | null;
            due_at: string | null;
          };
        }>("SELECT kg_set_claim_event_interval($1::jsonb) AS out", [
          JSON.stringify(payload),
        ]);
        const row = r.rows[0]!.out;
        return {
          claimId: row.claim_id,
          eventStartAt: row.event_start_at ? new Date(row.event_start_at).toISOString() : null,
          eventEndAt: row.event_end_at ? new Date(row.event_end_at).toISOString() : null,
          dueAt: row.due_at ? new Date(row.due_at).toISOString() : null,
        };
      });
    } catch (e) {
      mapDbActionError(e);
    }
  }
}
