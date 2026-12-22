/**
 * `PlanRunCreator` implementation for F975 UC-7 `confirmPlan`.
 *
 * Wraps the SAME "accept a human message, kick the executor" pipeline
 * `runAguiBridgeTurn` (`application/agent-run/agui-bridge.ts:350-355`) and the REST
 * `chat.controller.ts` message route both already use -- `acceptHumanMessage`'s own doc
 * calls it "人类消息进入 chat 的唯一入口", so this is the same door, not a second one.
 * `confirmPlan` does not know agent resolution, Skill pinning, or idempotency; this class
 * is where those existing rules get reused.
 *
 * Plan snapshots are persisted by executeAgentRun for every transport. This
 * adapter only accepts a continuation and returns its run identity; it owns no
 * secondary polling writer and does not depend on a browser staying connected.
 */
import { PlanEditError } from "../../application/plan-control/plan-edit-errors";
import { randomUUID } from "node:crypto";
import { acceptHumanMessage } from "../../application/chat/message-roundtrip";
import { chatPrivacyVisible } from "../chat/aidt-chat-privacy";
import { resolveVisibility } from "../../application/chat/resolve-visibility";
import { discloseDecided, guard, isDisclosed } from "../../application/security/permission-filter";
import type {
  ChatMessageCommandRepository, EnabledSkillVersionReader, PublishedAgentReader, ThreadMountedSkillReader,
} from "../../application/chat/message-command-ports";
import type { ChatRepository } from "../../application/chat/ports";
import type { DecisionIdFactory, IdentityRepository } from "../../application/identity/ports";
import type { OrgId } from "../../domain/org-id";
import type { AgentRunExecutorPort, AgentRunStore } from "../../application/agent-run/ports";
import type { LoggerPort } from "../../application/ports/logger.port";
import type {
  PlanRunCreator, PlanRunCreatorInput, PlanRunCreatorOutput,
} from "../../application/plan-control/plan-run-creator-port";
import type { PlanLedgerRepository, PlanRunStatusReader } from "../../application/plan-control/ports";
// 2026-08-27：`acceptHumanMessage` 的自动命名叠加模型摘要，见 `generate-thread-title.ts`
// 头注。这条通路也过 `acceptHumanMessage`，缺这三个字段编译期就会红。计划确认消息是
// 固定合成文案，不是真实用户输入——但 `autoTitleFromFirstMessage` 只在这是线程**首条**
// 消息时才会真正调用模型（`WHERE title=$默认名`），而 `createConfirmedRun` 的前置条件
// 是"线程上已有过一次真实 run"，也就必然已有过一条真实的首条消息，这里的模型调用
// 实践中恒是 no-op（`autoTitleThread` 命中 0 行）。
import type { GenerateThreadTitleDeps } from "../../application/chat/generate-thread-title";

export interface AcceptMessagePlanRunCreatorDeps extends GenerateThreadTitleDeps {
  readonly repo: IdentityRepository;
  readonly ids: DecisionIdFactory;
  readonly chat: ChatRepository;
  readonly commands: ChatMessageCommandRepository;
  readonly publishedAgents: PublishedAgentReader;
  readonly threadMounts: ThreadMountedSkillReader;
  /** #2514：`acceptHumanMessage` 的必填依赖，同 `threadMounts`。 */
  readonly enabledSkills: EnabledSkillVersionReader;
  readonly executor: AgentRunExecutorPort;
  /** `PgPlanLedgerRepository` implements both -- one instance behind two tokens
   * (`kernel.module.ts`'s own comment on `PLAN_RUN_STATUS_READER`'s provider), so widening
   * this field's type costs no new DI wiring. */
  readonly runs: PlanLedgerRepository & PlanRunStatusReader;
  /** issue #2250 -- needed to poll the confirmed run's own steps back for `write_todos`. */
  readonly agentRunStore: AgentRunStore;
  readonly logger: LoggerPort;
}

/**
 * ⚠ **The confirmation text is a fixed, synthetic system-authored message**, not something
 * a real user typed. `confirmPlan`'s `in` shape (`usecases.md` UC-7) has no free-text field
 * — the whole point of the confirm gate is "the PLAN is what was reviewed", not a fresh
 * prompt.
 *
 * ⚠ **Known gap, stated plainly**: each call mints a fresh `clientMessageId`
 * (`acceptHumanMessage`'s own idempotency key), so two `confirmPlan` calls -- including a
 * genuine client retry of the exact same `basedOnRevision` (confirming does not itself
 * mint a new ledger revision, so `PLAN_REVISION_CHANGED` does not catch a resend) -- create
 * TWO separate runs rather than deduplicating. Fixing that needs a stable idempotency key
 * derived from `(threadId, basedOnRevision)`, left as a follow-up rather than claimed.
 */
export const PLAN_CONFIRMATION_MESSAGE_TEXT = "（用户已确认当前计划，请按计划执行。）";
const LEGACY_TASK_RETRY = "（用户已请求重试这次失败的任务，请重新执行。）";

export class AcceptMessagePlanRunCreator implements PlanRunCreator {
  constructor(private readonly deps: AcceptMessagePlanRunCreatorDeps) {}

  readonly readTaskRetryText: NonNullable<PlanRunCreator["readTaskRetryText"]> = async (db, input) => {
    const { orgId, threadId, actorId, agentId, runId } = input;
    const thread = await this.deps.chat.findThreadFacts(orgId, threadId);
    if (!thread) return null;
    const access = await resolveVisibility(this.deps, { orgId, threadId, userId: actorId, projectId: thread.projectId });
    if (access.kind !== "allow" || access.actor.projectRole === "observer" || access.thread.archived) return null;

    // A failed run can itself be a legacy retry. Keep every intervening run as a
    // boundary, including a different author's turn. Only an audited retry may
    // advance to its immediate predecessor. Never take the last non-empty text.
    const guarded = await db.withTenant(orgId, async s => {
      const { rows } = await s.query<{ id: string; body: string | null; legacy_retry: boolean }>(
        `SELECT r.id, m.body,
                CASE WHEN m.body=$5 THEN EXISTS (
                  SELECT 1 FROM provenance_events e
                   WHERE e.org_id=$1 AND e.target_kind='thread' AND e.target_id=$2 AND e.actor_id=$3
                     AND e.type='human-edited' AND e.detail->>'runId'=r.id
                     AND e.detail @> '{"action":"retryPlanStep","planStepId":null}'::jsonb
                ) ELSE false END AS legacy_retry
           FROM agent_runs r
           LEFT JOIN chat_messages m ON m.org_id=r.org_id AND m.thread_id=r.thread_id AND m.id=r.input_message_id
             AND m.author_kind='human' AND m.author_id=$3 AND NOT m.raw_transcript AND NOT m.review_pending
             AND m.visibility_scope IS NULL AND r.status='failed' AND r.agent_id=$4
             AND r.aidt_selector_hash IS NULL AND ${chatPrivacyVisible("m")}
          WHERE r.org_id=$1 AND r.thread_id=$2
          ORDER BY r.created_at DESC, r.id DESC LIMIT 16`,
        [orgId, threadId, actorId, agentId, LEGACY_TASK_RETRY],
      );
      return guard({ kind: "project", id: thread.projectId ?? `personal:${threadId}` }, rows);
    });
    const result = discloseDecided(guarded, access.base);
    if (!isDisclosed(result) || result.payload[0]?.id !== runId) return null;
    const source = result.payload.find(row => !row.legacy_retry);
    if (source?.body == null) return null;
    // Preserve the existing continuation for attachment-only turns. Their
    // consumed upload IDs remain bound to the original message.
    return source.body.trim() ? source.body : LEGACY_TASK_RETRY;
  };

  async resumeCheckpoint(input: { readonly orgId: OrgId; readonly threadId: string;
    readonly actorId: string; readonly runId: string }): Promise<PlanRunCreatorOutput> {
    const latest = await this.deps.runs.getLatestRun(input.orgId, input.threadId);
    if (!latest || latest.runId !== input.runId || latest.pausedAt === null) {
      throw new PlanEditError("NO_PAUSED_STATE");
    }
    // The store atomically requeues this logical run and records checkpoint mode.
    // Repeated clicks cannot mint new messages or restart already-completed tools.
    const resumed = await this.deps.agentRunStore.resumeCheckpoint?.(input.orgId, input.runId);
    if (!resumed) throw new PlanEditError("NO_PAUSED_STATE");
    this.deps.executor.kick(input.orgId);
    return { runId: input.runId };
  }

  async createConfirmedRun(input: PlanRunCreatorInput): Promise<PlanRunCreatorOutput> {
    const latestRun = await this.deps.runs.getLatestRun(input.orgId, input.threadId);
    if (input.retryOfRunId && (latestRun?.runId !== input.retryOfRunId || latestRun.status !== "failed")) {
      throw new PlanEditError("NO_ACTIVE_RUN");
    }
    if (latestRun === null) {
      // No prior run on this thread means no agent ever produced a plan here -- confirming
      // a plan on a thread nothing has ever run on is not a state UC-7's precondition
      // ("gate.required===true") can reach (the gate requires todoCount>=2, which requires
      // a write_todos call, which requires a run). Surfacing this as a plain error rather
      // than guessing a default agent keeps the failure honest instead of silently
      // routing to whichever agent happens to be the org's default.
      throw new Error("PLAN_DELIVERY_FAILED: no prior agent run on this thread to continue");
    }

    const clientMessageId = randomUUID();
    const accepted = await acceptHumanMessage(this.deps, {
      userId: input.actorId, orgId: input.orgId, threadId: input.threadId,
      clientMessageId, text: input.messageText ?? PLAN_CONFIRMATION_MESSAGE_TEXT, agentId: latestRun.agentId,
      onAccepted: () => this.deps.executor.kick(input.orgId),
    });
    return { runId: accepted.agentRunId };
  }

}
