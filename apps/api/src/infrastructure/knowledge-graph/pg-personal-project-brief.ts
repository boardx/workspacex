/**
 * PB16（issue #8976，M2 · P0）—— `PersonalProjectBriefStorePort` 与本地模型归纳器实现。
 *
 * 纪律：
 *   1. 所有租户表读取均包裹在 `guard(personalSpaceRef(userId), ...)` 或 `guard({ kind: "project", id: projectId }, ...)`
 *      之内，由应用层持 `decidePersonalSpace` / `authorizeProjectViewer` 决策解包，`lint-permission-paths` 零豁免；
 *   2. 看板任务唯一复用 `TaskRepository.listVisibleWithin`；
 *   3. `ModelPersonalProjectBriefSynthesizer` 使用全新空白 `history: []` 且不传 `threadId`（I-PB-2 / I-PB-10），
 *      严格离线模式（`WORKSPACEX_STRICT_OFFLINE=1`）下拒绝一切非本地/自托管调用，零云端回退（I-PB-8）。
 */
import type { contextPack as CP, knowledgeGraph as KG } from "@repo/contracts";
import type { z } from "zod";
import type { ModelCallPort } from "../../application/agent-run/ports";
import type { TaskRepository } from "../../application/board/ports";
import type {
  BriefBoardAccess,
  BriefPersonalGoalRecord,
  BriefProjectClaimRecord,
  BriefProjectSlice,
  ModelBriefSynthesisOutput,
  PersonalProjectBriefStorePort,
  PersonalProjectBriefSynthesizerPort,
} from "../../application/knowledge-graph/build-personal-project-brief";
import type { DatabasePort, TenantSession } from "../../application/ports/database.port";
import { guard, type Guarded } from "../../application/security/permission-filter";
import { renderCard } from "../../domain/board/card-render";
import { claimExpired, claimNotYetEffective } from "../../domain/knowledge-graph/claim-time";
import type { OrgId } from "../../domain/org-id";
import type { KgExtractionModelConfig } from "./kg-extraction-model-config";
import { personalSpaceRef } from "./pg-knowledge-read";

type RetrievalChannel = z.infer<typeof CP.RetrievalChannel>;
type ClaimStatus = z.infer<typeof CP.ClaimStatus>;

const SELF_OWNERSHIP_RE = /(由我主持|由你主持|我主持|我负责|由我负责|我来跟进|我答应|本人主持)/;
const PENDING_RESCHEDULE_RE = /(还没确认能否改期|尚未确认能否改期|待确认改期|询问能否改期|能否推迟)/;

function inferOwnerUserId(
  statement: string,
  linkedTaskOwnerId: string | null,
  viewerUserId: string,
): string | null {
  if (linkedTaskOwnerId) return linkedTaskOwnerId;
  if (SELF_OWNERSHIP_RE.test(statement)) return viewerUserId;
  return null;
}

async function detectBriefDegradedChannels(
  s: TenantSession,
): Promise<readonly RetrievalChannel[]> {
  const degraded: RetrievalChannel[] = [];
  await s.query("SAVEPOINT pb16_graph_probe");
  try {
    await s.query("SELECT * FROM kg_graph_neighbors('{}'::text[]) LIMIT 1");
    await s.query("RELEASE SAVEPOINT pb16_graph_probe");
  } catch {
    await s.query("ROLLBACK TO SAVEPOINT pb16_graph_probe");
    await s.query("RELEASE SAVEPOINT pb16_graph_probe");
    degraded.push("graph");
  }
  const emb = await s.query<{ n: string }>("SELECT count(*) AS n FROM embedding_models");
  if (Number(emb.rows[0]?.n ?? "0") === 0) {
    degraded.push("vector");
  }
  return degraded;
}

export class PgPersonalProjectBriefStore implements PersonalProjectBriefStorePort {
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

  async isPersonalMemoryPaused(orgId: OrgId, userId: string): Promise<boolean> {
    return this.inUserTenant(orgId, userId, async (s) => {
      await s.query("SAVEPOINT pb16_memory_pause_probe");
      try {
        const r = await s.query<{ paused: boolean }>(
          "SELECT kg_get_personal_memory_paused() AS paused",
        );
        await s.query("RELEASE SAVEPOINT pb16_memory_pause_probe");
        return Boolean(r.rows[0]?.paused);
      } catch {
        await s.query("ROLLBACK TO SAVEPOINT pb16_memory_pause_probe");
        await s.query("RELEASE SAVEPOINT pb16_memory_pause_probe");
        return false;
      }
    });
  }

  async readPersonalGoals(
    orgId: OrgId,
    userId: string,
  ): Promise<Guarded<readonly BriefPersonalGoalRecord[]>> {
    const goals = await this.inUserTenant(orgId, userId, async (s) => {
      const now = new Date();
      const r = await s.query<{
        id: string;
        claim_kind: "goal" | "preference";
        statement: string;
        status: ClaimStatus;
        valid_from: Date | null;
        valid_to: Date | null;
        msg_id: string | null;
        excerpt: string | null;
      }>(
        `SELECT c.id,
                c.claim_kind,
                c.statement,
                c.status,
                c.valid_from,
                c.valid_to,
                (SELECT e.message_id
                   FROM claim_message_evidence e
                  WHERE e.org_id = c.org_id AND e.claim_id = c.id AND e.stance = 'supporting'
                  ORDER BY e.created_at ASC LIMIT 1) AS msg_id,
                (SELECT coalesce(e.excerpt, left(cm.body, 280))
                   FROM claim_message_evidence e
                   JOIN chat_messages cm ON cm.org_id = e.org_id AND cm.id = e.message_id
                  WHERE e.org_id = c.org_id AND e.claim_id = c.id AND e.stance = 'supporting'
                  ORDER BY e.created_at ASC LIMIT 1) AS excerpt
           FROM claims c
          WHERE c.org_id = $1
            AND c.revoked_at IS NULL
            AND c.status <> 'superseded'
            AND c.claim_kind IN ('goal', 'preference')
            AND (
              (c.scope_kind = 'personal' AND c.scope_id = $2)
              OR (
                c.scope_kind = 'chat_session'
                AND EXISTS (
                  SELECT 1 FROM chat_threads t
                   WHERE t.org_id = c.org_id AND t.id = c.scope_id
                     AND t.project_id IS NULL AND t.created_by = $2 AND NOT t.archived
                )
              )
            )
          ORDER BY (c.status = 'accepted') DESC, c.created_at DESC, c.id ASC`,
        [orgId, userId],
      );

      const seenStatements = new Set<string>();
      const out: BriefPersonalGoalRecord[] = [];
      for (const row of r.rows) {
        if (
          claimNotYetEffective(row.valid_from?.toISOString(), now) ||
          claimExpired(row.valid_to?.toISOString(), now)
        ) {
          continue;
        }
        const key = row.statement.trim();
        if (seenStatements.has(key)) continue;
        seenStatements.add(key);

        out.push({
          id: row.id,
          kind: row.claim_kind,
          statement: row.statement,
          status: row.status,
          anchor: row.msg_id
            ? {
                segmentId: row.msg_id,
                stance: "supporting",
                sourceKind: "chat_message",
                sourceRef: row.msg_id,
                excerpt: (row.excerpt ?? row.statement).slice(0, 280),
                locator: null,
                revoked: false,
              }
            : null,
        });
      }
      return out;
    });

    return guard(personalSpaceRef(userId), goals);
  }

  async readProjectBriefSlice(
    orgId: OrgId,
    userId: string,
    projectId: string,
    boardAccess: BriefBoardAccess | null,
  ): Promise<Guarded<BriefProjectSlice>> {
    const slice = await this.inUserTenant(orgId, userId, async (s): Promise<BriefProjectSlice> => {
      const now = new Date();
      const rawTasks = boardAccess
        ? await this.tasks.listVisibleWithin(s, {
            orgId,
            userId,
            projectIds: [projectId],
            role: boardAccess.role,
            groupId: boardAccess.groupId,
          })
        : [];
      const renderedTasks = rawTasks.map(renderCard).map((t) => ({
        id: t.id,
        projectId: t.projectId ?? projectId,
        title: t.title,
        status: t.status,
        ownerUserId: t.ownerUserId,
        dueAt: t.dueAt,
      }));
      const taskById = new Map(renderedTasks.map((t) => [t.id, t] as const));

      const linkRows = await s.query<{ claim_id: string; task_id: string }>(
        `SELECT claim_id, task_id
           FROM kg_personal_commitment_task_links
          WHERE org_id = $1 AND user_id = $2 AND project_id = $3`,
        [orgId, userId, projectId],
      );
      const linkedTaskByClaim = new Map(
        linkRows.rows.map((r) => [r.claim_id, r.task_id] as const),
      );

      const claimRows = await s.query<{
        id: string;
        claim_kind: KG.KgClaimKind | null;
        statement: string;
        status: ClaimStatus;
        due_at: Date | null;
        event_start_at: Date | null;
        event_end_at: Date | null;
        valid_from: Date | null;
        valid_to: Date | null;
        todo_state: KG.KgTodoStatus | null;
        msg_id: string | null;
        excerpt: string | null;
        sup_link_cnt: string;
        contra_cnt: string;
      }>(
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
                (SELECT e.message_id
                   FROM claim_message_evidence e
                   JOIN chat_messages cm ON cm.org_id = e.org_id AND cm.id = e.message_id
                  WHERE e.org_id = c.org_id AND e.claim_id = c.id AND e.stance = 'supporting'
                    AND cm.visibility_scope IS NULL
                  ORDER BY e.created_at ASC LIMIT 1) AS msg_id,
                (SELECT coalesce(e.excerpt, left(cm.body, 280))
                   FROM claim_message_evidence e
                   JOIN chat_messages cm ON cm.org_id = e.org_id AND cm.id = e.message_id
                  WHERE e.org_id = c.org_id AND e.claim_id = c.id AND e.stance = 'supporting'
                    AND cm.visibility_scope IS NULL
                  ORDER BY e.created_at ASC LIMIT 1) AS excerpt,
                (SELECT count(*)
                   FROM claim_message_evidence e
                  WHERE e.org_id = c.org_id AND e.claim_id = c.id AND e.stance = 'supporting') AS sup_link_cnt,
                (SELECT count(*)
                   FROM claim_message_evidence e
                  WHERE e.org_id = c.org_id AND e.claim_id = c.id AND e.stance = 'contradicting') AS contra_cnt
           FROM claims c
          WHERE c.org_id = $1
            AND c.revoked_at IS NULL
            AND c.status <> 'superseded'
            AND c.claim_kind IN ('decision', 'todo')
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

      const claims: BriefProjectClaimRecord[] = [];
      for (const r of claimRows.rows) {
        if (
          r.todo_state === "dropped" ||
          (Number(r.sup_link_cnt) > 0 && r.msg_id === null) ||
          claimNotYetEffective(r.valid_from?.toISOString(), now) ||
          claimExpired(r.valid_to?.toISOString(), now)
        ) {
          continue;
        }
        const linkedTaskId = linkedTaskByClaim.get(r.id) ?? null;
        const linkedTask = linkedTaskId ? (taskById.get(linkedTaskId) ?? null) : null;
        const ownerUserId = inferOwnerUserId(
          r.statement,
          linkedTask?.ownerUserId ?? null,
          userId,
        );

        claims.push({
          id: r.id,
          kind: r.claim_kind ?? "decision",
          statement: r.statement,
          status: r.status,
          ownerUserId,
          dueAt: r.due_at?.toISOString() ?? null,
          eventStartAt: r.event_start_at?.toISOString() ?? null,
          eventEndAt: r.event_end_at?.toISOString() ?? null,
          pendingReschedule: PENDING_RESCHEDULE_RE.test(r.statement),
          hasContradiction: r.status === "contested" || Number(r.contra_cnt) > 0,
          linkedTaskId,
          anchor: r.msg_id
            ? {
                segmentId: r.msg_id,
                stance: "supporting",
                sourceKind: "chat_message",
                sourceRef: r.msg_id,
                excerpt: (r.excerpt ?? r.statement).slice(0, 280),
                locator: null,
                revoked: false,
              }
            : null,
        });
      }

      const degradedChannels = await detectBriefDegradedChannels(s);

      return {
        claims,
        tasks: renderedTasks,
        degradedChannels,
      };
    });

    return guard({ kind: "project", id: projectId }, slice);
  }
}

const PERSONAL_BRIEF_SYSTEM_PROMPT =
  "你是本机周会准备助手。你只能根据输入 JSON 中的已核实证据包（confirmedPersonalGoals、verifiedOverlaps、unverifiedItems、completedTasks）生成中文建议，" +
  "严禁编造输入中不存在的事实、时间或项目。请结合 confirmedPersonalGoals 为冲突提供两个具体选项与缺失信息，" +
  "只输出一个 JSON 对象：{\"recommendedOption\":\"主建议\",\"alternativeOption\":\"备选方案\",\"missingConfirmation\":\"尚需向谁确认什么\"}。";

const PROJECT_PREVIEW_SYSTEM_PROMPT =
  "你是项目周会纪要预览助手。你只能使用输入 JSON 中属于当前单一目标项目的 sharedProjectItems 与 completedProjectTasks 生成一段简洁的中文周会准备预览，" +
  "严禁提及任何其他项目或个人隐私目标；凡属下一步待议的行动建议必须显式标注「（建议）」。" +
  "只输出一个 JSON 对象：{\"previewDraftText\":\"可分享给本项目成员的预览正文\"}。";

function extractJsonRecord(raw: string): Record<string, unknown> | null {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    const parsed = JSON.parse(raw.slice(start, end + 1));
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export class ModelPersonalProjectBriefSynthesizer
  implements PersonalProjectBriefSynthesizerPort
{
  constructor(
    private readonly model: ModelCallPort,
    private readonly config: KgExtractionModelConfig,
  ) {}

  async synthesize(call: {
    readonly purpose: KG.PersonalBriefPurpose;
    readonly promptPayloadJson: string;
  }): Promise<ModelBriefSynthesisOutput> {
    if (!this.config.enabled || !this.config.modelId) {
      throw new Error("LOCAL_MODEL_UNAVAILABLE");
    }

    const completion = await this.model.complete({
      modelProvider: this.config.provider,
      modelId: this.config.modelId,
      // 严禁传 threadId 且 history 恒为空数组：保证全新空白上下文且不写入任何会话历史或抽取队列（I-PB-2 / I-PB-10）
      system:
        call.purpose === "project_preview"
          ? PROJECT_PREVIEW_SYSTEM_PROMPT
          : PERSONAL_BRIEF_SYSTEM_PROMPT,
      history: [],
      user: `已筛选证据包 JSON：\n${call.promptPayloadJson}`,
    });

    const parsed = extractJsonRecord(completion.text);
    if (!parsed) {
      return { modelId: this.config.modelId };
    }

    if (call.purpose === "project_preview") {
      const draft =
        typeof parsed.previewDraftText === "string" ? parsed.previewDraftText.trim() : undefined;
      return {
        modelId: this.config.modelId,
        ...(draft ? { previewDraftText: draft } : {}),
      };
    }

    const rec =
      typeof parsed.recommendedOption === "string" ? parsed.recommendedOption.trim() : undefined;
    const alt =
      typeof parsed.alternativeOption === "string" ? parsed.alternativeOption.trim() : undefined;
    const missing =
      typeof parsed.missingConfirmation === "string"
        ? parsed.missingConfirmation.trim()
        : undefined;

    return {
      modelId: this.config.modelId,
      ...(rec ? { recommendedOption: rec } : {}),
      ...(alt ? { alternativeOption: alt } : {}),
      ...(missing ? { missingConfirmation: missing } : {}),
    };
  }
}
