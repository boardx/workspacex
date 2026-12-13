import type { SkillExecutionViewer } from "../../application/agent-run/ports";
import { SKILL_LISTING_JOIN, SKILL_VISIBILITY_COLUMNS, skillRequesterTeam, visibleSkillVersionIds, type SkillListingVisibility } from "../skill/wave2-skill-visibility";
import { chatPrivacyVisible, runPrivacyVisible } from "../chat/aidt-chat-privacy";
import {CreditRequiredBody} from "@repo/contracts/billing-consumption";
import type { AidtRunContextSnapshotStore } from "../../application/aidt-run-context/ports";
import {ownedRunCreditFailure} from "../../application/agent-run/run-credit-failure";
import {CreditConsumptionError} from "../../application/billing/credit-consumption";
import { SkillActivityFact } from "@repo/contracts/skill-activity";
import { resolveReportFilePolicyProject } from '../report-files/pg-report-file-policy-project';
import { DEFAULT_STALE_RUNNING_THRESHOLD_MS } from "../../application/agent-run/ports";
import { legacyExecutionEvents } from "../../application/agent-run/legacy-execution-events";
import { RestorableInterrupt } from "@repo/contracts/agent-interrupts";
import { ESCALATE_TOOL_NAME, EscalateDecision } from "@repo/contracts/agent-role";
import type { z } from "zod";
import { applyEditedInterruptArgs } from "../../application/agent-run/decided-interrupt";
import { registerRunArtifacts } from "../artifacts-steering/register-run-artifacts";
import { ExecutionEvent, type ExecutionEventInput } from "@repo/contracts/execution-journal";
/**
 * PostgreSQL implementation of the #414 run store.
 *
 * ## The claim is the exactly-once guarantee
 *
 * `claimQueued` is one `withTenant` call, i.e. one transaction, containing
 * `SELECT ... FOR UPDATE SKIP LOCKED` and the `queued -> running` UPDATE. Two executors
 * racing the same run cannot both leave `queued`, so the one model call cannot be made
 * twice. Same shape, same reason, as `pg-ingestion-repository`'s `claimNext`.
 *
 * ## There is deliberately no cross-tenant claim
 *
 * `agent_runs` has RLS FORCEd, and a query with no tenant context does not error -- it
 * sees zero rows, which reads as "nothing to do" forever. A process serving many orgs
 * calls `claimQueued` once per org, exactly as `pg-ingestion-repository`'s header says.
 *
 * ## `resultMessageId` is PROJECTED, never stored twice
 *
 * The durable run/assistant-message link is `chat_messages.agent_run_id` with its unique
 * index (#415's migration). This file reads it through a LEFT JOIN. A `result_message_id`
 * column on `agent_runs` would be a second copy of one fact, and this repository has drifted
 * that way five times before.
 */
import { createHash, randomUUID } from "node:crypto";
import { standardCapabilities as SC } from "@repo/contracts";
import type { DatabasePort } from "../../application/ports/database.port";
import type { OrgId } from "../../domain/org-id";
import { guard, type Guarded } from "../../application/security/permission-filter";
import { numberRunCitations, type RunCitation } from "../../application/agent-run/standard-cite";
import type {
  AgentRunStore, AppendedRunDelta, AppendedRunStep, ClaimOutcome, ClaimedAgentRun, HistoryAttachmentMeta,
  PendingWriteback, PinnedSkillContent, RunDelta, RunFailureCode, RunFailureReason, RunLifecycleStatus, RunOutputFile,
  RunLocator, RunProjection, ThreadContextState, ThreadHistoryMessage,
  TranscriptContentCipher, TranscriptStep,
} from "../../application/agent-run/ports";

interface ClaimRow {
  aidt_selector_hash?: string | null;
  runtime_profile: "legacy" | "native-v1";
  pending_permission_request_id?: string | null;
  lease_epoch?: number;
  checkpoint_resume?: boolean;
  id: string; thread_id: string; project_id: string; input_message_id: string;
  input_text: string; agent_id: string; agent_version_id: string; instructions: string;
  skill_version_ids: unknown; model_provider: string; model_id: string;
  pending_decision?: string | null;
  pending_tool_name?: string | null;
  pending_edited_args?: string | null;
}

interface RunRow {
  recovery_diagnostic?: string | null;
  /** issue #3211 ①：终态失败成因（有界枚举，见契约 `AgentRunFailureReason`）。 */
  failure_reason?: string | null;
  credit_failure?:unknown;
  cancel_requested_at?: Date | null;
  id: string; thread_id: string; project_id: string; input_message_id: string;
  agent_id: string; agent_version_id: string; skill_version_ids: unknown;
  model_provider: string; model_id: string; status: string; error_code: string | null;
  result_message_id: string | null; created_at: Date;
  pending_tool_name?: string | null;
  pending_args_summary?: string | null;
  pending_permission_request_id?: string | null;
  pending_interrupt?: RestorableInterrupt | null;
  pending_decision?: string | null;
  /** issue #3310 ②：用户裁决时被采纳的编辑值原文（`decidePermissionRequest` 写入）。 */
  pending_edited_args?: unknown;
  /** issue #3310 ① / ③：append-only 的裁决留痕（见同名迁移）。 */
  resolved_approvals?: unknown;
  /** issue #3302：本条 run 上已被接受的授权裁决次数与最后一档（见 `decidePermissionRequest`）。 */
  permission_decision_count?: number | string | null;
  last_permission_decision?: string | null;
}

interface StepRow {
  kind: string; status: string; started_at: Date; ended_at: Date;
  input_digest: string | null; output_digest: string | null; failure_code: string | null;
  tool_name: string | null; tool_args_summary: string | null; tool_result_summary: string | null;
  planning_note: string | null;
  /** #742 Gap 1 -- see `AppendedRunStep.toolCallId`'s own doc. */
  tool_call_id: string | null;
}

interface ClaimDetailRow {
  // F155：`chat_threads.project_id` 自 #594 起可空（个人线程），这里跟着改成可空——
  // 驱动本来就会回 `null`，之前只是类型上没承认。见 `ClaimedAgentRun.projectId` 的注释。
  id: string; project_id: string | null; input_text: string; instructions: string;
  requester_user_id: string;
  skill_scope: "agent_pins" | "general" | null;
  agent_pinned_skill_version_ids: unknown;
  input_attachments: unknown;
  /** DA-07b resume 续号的唯一事实源——见 `ClaimedAgentRun.resumeStepSeqBase` 的文档。 */
  max_step_seq: number;
}

function toStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((v): v is string => typeof v === "string");
}

/**
 * V9-b 前置 A（#970）—— 把 `json_agg(json_build_object('filename',…,'mime',…))` 的结果收成
 * `HistoryAttachmentMeta[]`。SQL 侧已 `COALESCE(..., '[]')`，这里再兜一层脏输入（非数组、
 * 缺字段、非字符串一律丢弃）——附件元数据是「锦上添花」，绝不能因为一条坏行让整次运行失败。
 */
function toAttachmentMeta(value: unknown): HistoryAttachmentMeta[] {
  if (!Array.isArray(value)) return [];
  const out: HistoryAttachmentMeta[] = [];
  for (const v of value) {
    if (v && typeof v === "object"
      && typeof (v as { filename?: unknown }).filename === "string"
      && typeof (v as { mime?: unknown }).mime === "string") {
      const o = v as { attachmentId?: unknown; filename: string; mime: string; extractionStatus?: unknown; extractedExcerpt?: unknown };
      out.push({
        filename: o.filename,
        mime: o.mime,
        ...(typeof o.attachmentId === "string" ? { attachmentId: o.attachmentId } : {}),
        // V9-b(F153)：抽取状态/摘录（旧行/未抽取时 status 恒 'pending'、excerpt 为 null）。
        ...(typeof o.extractionStatus === "string" ? { extractionStatus: o.extractionStatus } : {}),
        ...(typeof o.extractedExcerpt === "string" ? { extractedExcerpt: o.extractedExcerpt } : {}),
      });
    }
  }
  return out;
}

/**
 * V9-b 前置 A（#970）—— 按 `message_id` 聚合该消息的附件元数据成一个 json 数组的 SQL 片段。
 * 单源在这里，claim（触发消息）与 readThreadHistory（历史消息）两处都用它，避免第二份会漂移的
 * 聚合写法。`$msgIdExpr` 传入外层消息 id 的列引用（如 `r.input_message_id` 或 `m.id`）。
 */
function attachmentsAggSql(msgIdExpr: string): string {
  return `COALESCE(
    (SELECT json_agg(json_build_object(
              'attachmentId', a.id, 'filename', a.filename, 'mime', a.mime,
              'extractionStatus', a.extraction_status, 'extractedExcerpt', a.extracted_excerpt)
              ORDER BY a.created_at, a.id)
       FROM chat_message_attachments a
      WHERE a.org_id = $1 AND a.message_id = ${msgIdExpr}),
    '[]'::json)`;
}

export class PgAgentRunRepository implements AgentRunStore {
  /**
   * Phase 14 F15 -- `cipher` is optional and defaults to `null` so every existing call site
   * (`new PgAgentRunRepository(db)`, across `kernel.module.ts` and ~10 test files) keeps
   * compiling and behaving byte-for-byte as before. `null` means "no transcript key
   * configured": `appendStep` then writes no full-content columns (behaves exactly as it did
   * before this feature) and `readRunTranscriptSteps` reports every step as
   * `decryptStatus: "unreadable"` -- see `transcript-content-cipher.ts`'s header for why
   * that degradation is deliberate rather than a startup failure.
   */
  constructor(
    private readonly db: DatabasePort,
    private readonly cipher: TranscriptContentCipher | null = null,
    private readonly aidtContexts?: Pick<AidtRunContextSnapshotStore, "readIn">,
  ) {}

  claimQueued(orgId: OrgId, limit: number): Promise<readonly ClaimOutcome[]> {
    return this.db.withTenant(orgId, async (s) => {
      // Acceptance and dispatch use this same row lock. Different workers may claim
      // different threads, but never two executions from one thread at the same time.
      const threads = await s.query<{id:string}>(
        `SELECT t.id FROM chat_threads t WHERE t.org_id=$1
          AND EXISTS (SELECT 1 FROM agent_runs q WHERE q.org_id=t.org_id AND q.thread_id=t.id AND q.status='queued')
          AND NOT EXISTS (SELECT 1 FROM agent_runs active WHERE active.org_id=t.org_id AND active.thread_id=t.id
            AND active.status NOT IN ('queued','succeeded','failed','cancelled'))
          ORDER BY t.id LIMIT $2 FOR UPDATE OF t SKIP LOCKED`, [orgId,limit]);
      if (!threads.rows.length) return [];
      const claimed = await s.query<ClaimRow>(
        `UPDATE agent_runs r
            SET status='running', started_at=now(), heartbeat_at=now(), lease_epoch=lease_epoch+1, lease_expires_at=now()+($3::bigint * interval '1 millisecond')
          WHERE r.org_id=$1
            AND r.id IN (
              SELECT head.id FROM agent_runs head
               WHERE head.org_id=$1 AND head.thread_id=ANY($2::text[]) AND head.status='queued'
                 AND head.id=(SELECT q.id FROM agent_runs q WHERE q.org_id=head.org_id
                   AND q.thread_id=head.thread_id AND q.status='queued' ORDER BY q.created_at,q.id LIMIT 1)
                 AND NOT EXISTS (SELECT 1 FROM agent_runs active WHERE active.org_id=head.org_id
                   AND active.thread_id=head.thread_id AND active.status NOT IN ('queued','succeeded','failed','cancelled'))
               ORDER BY head.created_at,head.id
               FOR UPDATE OF head SKIP LOCKED
            )
        RETURNING r.id, r.thread_id, r.input_message_id, r.agent_id, r.agent_version_id,
                  r.skill_version_ids, r.model_provider, r.model_id, r.runtime_profile, r.pending_decision,
                  r.pending_tool_name, r.pending_edited_args, r.checkpoint_resume, r.lease_epoch, r.pending_permission_request_id, r.aidt_selector_hash`,
        [orgId, threads.rows.map(thread=>thread.id), DEFAULT_STALE_RUNNING_THRESHOLD_MS],
      );
      if (claimed.rows.length === 0) return [];
      // The claim's RETURNING cannot join, so the immutable trimmings (the thread's
      // project, the human text, the pinned version's instructions) are read after it --
      // all three are immutable for the life of the run, so reading them a statement
      // later cannot observe a different value than the claim did.
      const ids = claimed.rows.map((row) => row.id);
      const detail = await s.query<ClaimDetailRow>(
        `SELECT r.id, t.project_id, m.body AS input_text, v.instructions,
                r.skill_scope, v.skill_version_ids AS agent_pinned_skill_version_ids,
                m.author_id AS requester_user_id,
                ${attachmentsAggSql("r.input_message_id")} AS input_attachments,
                COALESCE(
                  (SELECT MAX(seq) FROM agent_run_steps WHERE org_id=r.org_id AND run_id=r.id),
                  1
                ) AS max_step_seq
           FROM agent_runs r
           JOIN chat_threads t ON t.id=r.thread_id AND t.org_id=r.org_id
           JOIN chat_messages m ON m.id=r.input_message_id AND m.org_id=r.org_id
           JOIN agent_versions v ON v.id=r.agent_version_id AND v.agent_id=r.agent_id
          WHERE r.org_id=$1 AND r.id = ANY($2::text[])`,
        [orgId, ids],
      );
      const byId = new Map(detail.rows.map((row) => [row.id, row]));
      const runs: ClaimOutcome[] = [];
      for (const row of claimed.rows) {
        const extra = byId.get(row.id);
        // A claimed run whose pinned Agent version, thread or input message is no longer
        // readable has nothing to execute. It is REPORTED, not skipped: the claim above
        // already moved it out of `queued`, so skipping would strand it in `running`.
        if (extra === undefined) {
          runs.push({ kind: "unresolvable", runId: row.id, leaseEpoch:row.lease_epoch });
          continue;
        }
        let policyProjectId: string | null;
        try {
          policyProjectId = await resolveReportFilePolicyProject(s, orgId, row.id,
            extra.requester_user_id, row.thread_id, extra.project_id);
        } catch {
          runs.push({ kind: "unresolvable", runId: row.id, leaseEpoch: row.lease_epoch });
          continue;
        }
        let aidtContext: Awaited<ReturnType<AidtRunContextSnapshotStore["readIn"]>> | undefined;
        if (row.aidt_selector_hash != null) {
          try { aidtContext = await this.aidtContexts?.readIn(s, orgId, row.id); }
          catch { runs.push({ kind: "unresolvable", runId: row.id, leaseEpoch: row.lease_epoch }); continue; }
        }
        const run: ClaimedAgentRun = {
          ...(row.aidt_selector_hash == null ? {} : { aidtSelectorHash: row.aidt_selector_hash, ...(aidtContext ? { aidtContext } : {}) }),
          runId: row.id,
          runtimeProfile: row.runtime_profile,
          leaseEpoch: row.lease_epoch,
          threadId: row.thread_id,
          projectId: extra.project_id,
          policyProjectId,
          inputMessageId: row.input_message_id,
          inputText: extra.input_text,
          inputAttachments: toAttachmentMeta(extra.input_attachments),
          // F159：计量要归属到人，而 `agent_runs` 本身没有「谁触发的」这一列——
          // 触发它的那条人类消息的作者就是那个人，同一次 JOIN 顺手带出来。
          requesterUserId: extra.requester_user_id,
          checkpointResume: row.checkpoint_resume === true,
          agentId: row.agent_id,
          agentVersionId: row.agent_version_id,
          instructions: extra.instructions,
          skillScope: extra.skill_scope,
          agentPinnedSkillVersionIds: toStringArray(extra.agent_pinned_skill_version_ids),
          skillVersionIds: toStringArray(row.skill_version_ids),
          modelProvider: row.model_provider,
          modelId: row.model_id,
          // UX-9 D4：edit 的降级路径也 fail closed——'edit' 行缺 pending_edited_args
          // 只能来自数据损坏（editAndRequeue 单语句同写两列），editedArgsJson 传
          // "null" 让 provider 的对象校验去报 ModelCallError，绝不静默当 approve。
          permissionRequestId: row.pending_permission_request_id ?? undefined,
          pendingDecision: row.pending_decision === "approve"
            ? { kind: "approve" as const }
            : row.pending_decision === "edit"
              ? {
                kind: "edit" as const,
                toolName: row.pending_tool_name ?? "unknown",
                editedArgsJson: row.pending_edited_args ?? "null",
              }
              : row.pending_decision === "deny"
                ? { kind: "deny" as const }
                : null,
          // DA-07b resume 续号（本次修复，见 `ClaimedAgentRun.resumeStepSeqBase` 文档）：
          // 只在真的是一次 resume 时才带上——新 run 的 `max_step_seq` 恒为 1（只有
          // acceptance 写的那一行），与"未定义时退回旧硬编码 1"完全等价，这里仍然只在
          // pending_decision 非空时赋值，让"从未 resume 过"的路径在类型和取值上都不可能
          // 因为这次改动而改变一个字节。
          ...((row.checkpoint_resume || (row.pending_decision !== null && row.pending_decision !== undefined))
            ? { resumeStepSeqBase: extra.max_step_seq }
            : {}),
        };
        if (row.aidt_selector_hash != null && (!aidtContext || aidtContext.ref.kind !== "project" || aidtContext.ref.id !== run.projectId)) {
          runs.push({ kind: "unresolvable", runId: row.id, leaseEpoch: row.lease_epoch }); continue;
        }
        runs.push({ kind: "executable", run });
      }
      return runs;
    });
  }

  readPinnedSkills(
    orgId: OrgId,
    versionIds: readonly string[],
    viewer?: SkillExecutionViewer,
  ): Promise<readonly PinnedSkillContent[]> {
    return this.db.withTenant(orgId, async (s) => {
      if (versionIds.length === 0) return [];
      // Set app.current_user_id when a requester user is known so org-owned
      // skills governed by skills_tenant RLS (creator_id = app.current_user_id)
      // remain readable during chat runs and tool execution.
      if (typeof viewer === "string" && viewer.trim().length > 0) {
        await s.query("SELECT set_config('app.current_user_id', $1, true)", [viewer]);
      }
      // #725: also read the Skill's `stable_name`/`name` -- the tool identity/description
      // `tool-definitions.ts` builds from a pinned Skill. Same join shape as before, one
      // more table (`skills`) for the two extra columns.
      //
      const requesterTeamId = await skillRequesterTeam(s, orgId, viewer);
      const result = await s.query<SkillListingVisibility & {
        version_id: string; skill_id: string; content: Buffer; stable_name: string; name: string;
        path: string; media_type: string; digest: string;
      }>(
        `SELECT f.version_id, f.content, sk.id AS skill_id, sk.stable_name, sk.name, ${SKILL_VISIBILITY_COLUMNS},
                f.path, f.media_type, f.digest
           FROM skill_version_files f
           JOIN skill_versions v ON v.id=f.version_id
           JOIN skills sk ON sk.id=v.skill_id
           ${SKILL_LISTING_JOIN}
          WHERE f.version_id = ANY($1::text[])
            AND v.published AND sk.status = 'enabled'
            AND (ai_catalog_legacy_version_runnable('skill',sk.id,v.id) OR EXISTS (
              SELECT 1 FROM ai_catalog_publications p WHERE p.kind='skill' AND p.entity_id=sk.id AND p.version_id=v.id
                AND ((v.manifest->'work') IS NULL OR ai_catalog_work_skill_is_verified(sk.id,v.id,v.content_digest))
            ))
          ORDER BY f.version_id, f.path`,
        [versionIds],
      );
      const visible = new Set(visibleSkillVersionIds(result.rows, requesterTeamId));
      const rowsByVersion = new Map<string, typeof result.rows>();
      for (const row of result.rows) {
        if (!visible.has(row.version_id)) continue;
        const rows = rowsByVersion.get(row.version_id) ?? [];
        rows.push(row);
        rowsByVersion.set(row.version_id, rows);
      }
      const byVersion = new Map<string, PinnedSkillContent>();
      for (const [versionId, rows] of rowsByVersion) {
        const entry = rows.find((row) => row.path === "SKILL.md");
        if (!entry) continue;
        const files = rows.map((row) => {
          // bytea is encoded directly: assets may be binary, never UTF-8 roundtripped.
          if (createHash("sha256").update(row.content).digest("hex") !== row.digest) {
            throw new Error(`Skill package integrity mismatch: ${versionId}/${row.path}`);
          }
          return { path: row.path, contentBase64: row.content.toString("base64"),
            mediaType: row.media_type, digest: row.digest };
        });
        const skillPackage = SC.TrustedSkillPackage.parse({ skillId: entry.skill_id, versionId, files });
        byVersion.set(versionId, {
          versionId, stableName: entry.stable_name, name: entry.name,
          content: new TextDecoder("utf-8", { fatal: true }).decode(entry.content),
          package: skillPackage,
        });
      }
      // In the ORDER THE SNAPSHOT PINNED, and missing entries are omitted rather than
      // substituted -- the caller compares lengths and fails the run.
      return versionIds
        .filter((id) => byVersion.has(id))
        .map((id) => byVersion.get(id)!);
    });
  }

  async appendStep(orgId: OrgId, step: AppendedRunStep): Promise<void> {
    await this.db.withTenant(orgId, async (s) => {
      // Phase 14 F15 -- encrypt the FULL content here, in infrastructure, never upstream:
      // `execute-run.ts` (application) may not import the cipher directly (ADR-020), so it
      // hands over plaintext on `AppendedRunStep.inputFullContent`/`outputFullContent` and
      // this is the one place it gets sealed. `this.cipher === null` (no key configured) or
      // the field left `undefined`/`null` (this cut has not threaded it through for this
      // step's kind yet) both fall through to storing NULL -- an honest "no full content for
      // this row", never a fabricated value. See `transcript-content-cipher.ts`'s header.
      const inputFullContentEnc = step.inputFullContent == null
        ? null : (this.cipher?.encrypt(step.inputFullContent) ?? null);
      const outputFullContentEnc = step.outputFullContent == null
        ? null : (this.cipher?.encrypt(step.outputFullContent) ?? null);
      // #742 Gap 1: still a plain INSERT, never an UPDATE -- `agent_run_steps` stays
      // append-only (grants + trigger unchanged by this feature). An `in_progress` row and
      // the terminal row that later reports the SAME tool call are two separate rows that
      // share `tool_call_id`; `readRun` below folds them back into one at read time.
      await s.query(
        `INSERT INTO agent_run_steps
           (id,org_id,run_id,seq,kind,status,started_at,ended_at,
            input_digest,output_digest,failure_code,
            tool_name,tool_args_summary,tool_result_summary,planning_note,tool_call_id,
            input_full_content_enc,output_full_content_enc)
         VALUES ($1,$2,$3,$4,$5,$6,$7::timestamptz,$8::timestamptz,$9,$10,$11,$12,$13,$14,$15,$16,
                 $17,$18)`,
        [randomUUID(), orgId, step.runId, step.seq, step.kind, step.status,
          step.startedAt, step.endedAt, step.inputDigest, step.outputDigest, step.failureCode,
          step.toolName, step.toolArgsSummary, step.toolResultSummary, step.planningNote,
          step.toolCallId, inputFullContentEnc, outputFullContentEnc],
      );
    });
  }

  /**
   * issue #3440（重新设计）—— 见 `AgentRunStore.readToolCallAttributionSteps` 的头注。
   * 只读 `tool_name`/`tool_args_summary` 两列，不碰 `input_full_content_enc`/
   * `output_full_content_enc`（不需要解密，也不该在这条安全判定路径上依赖 cipher 是否
   * 配置——归因失败要 fail closed 到"每次都问"，不该因为 cipher 缺失而连带失败）。
   */
  /** AG06 —— 见 `AgentRunStore.readPinnedEscalationPolicy`。只读 policy 一列。 */
  async readPinnedEscalationPolicy(orgId: OrgId, runId: string): Promise<unknown> {
    return this.db.withTenant(orgId, async (s) => {
      const { rows } = await s.query<{ escalation_policy: unknown }>(
        `SELECT v.escalation_policy
           FROM agent_runs r
           JOIN agent_versions v ON v.id=r.agent_version_id
          WHERE r.org_id=$1 AND r.id=$2`,
        [orgId, runId],
      );
      return rows[0]?.escalation_policy ?? null;
    });
  }

  /** AG05 —— 见 `AgentRunStore.readRunWorkflowContext`。钉住版本的白名单 + 请求人（同 findRequesterUserId 的 join）。 */
  async readRunWorkflowContext(orgId: OrgId, runId: string): Promise<{
    agentId: string; agentVersionId: string; workflowAllowlist: string[]; requesterUserId: string | null;
    agentPinnedSkillCount: number;
  } | null> {
    return this.db.withTenant(orgId, async (s) => {
      const { rows } = await s.query<{ agent_id: string; agent_version_id: string; workflow_allowlist: string[] | null; author_id: string | null; pinned_skill_count: number }>(
        `SELECT r.agent_id, r.agent_version_id, v.workflow_allowlist, m.author_id,
                jsonb_array_length(coalesce(to_jsonb(v.skill_version_ids),'[]'::jsonb))::int AS pinned_skill_count
           FROM agent_runs r
           JOIN agent_versions v ON v.id=r.agent_version_id AND v.agent_id=r.agent_id
           LEFT JOIN chat_messages m ON m.id=r.input_message_id AND m.org_id=r.org_id
                AND m.author_kind='human' AND m.thread_id=r.thread_id
          WHERE r.org_id=$1 AND r.id=$2`,
        [orgId, runId],
      );
      const row = rows[0];
      if (!row) return null;
      return {
        agentId: row.agent_id, agentVersionId: row.agent_version_id,
        workflowAllowlist: [...(row.workflow_allowlist ?? [])], requesterUserId: row.author_id ?? null,
        agentPinnedSkillCount: Number(row.pinned_skill_count ?? 0),
      };
    });
  }

  async readToolCallAttributionSteps(
    orgId: OrgId, runId: string,
  ): Promise<readonly { readonly toolName: string; readonly toolArgsSummary: string | null }[]> {
    return this.db.withTenant(orgId, async (s) => {
      const { rows } = await s.query<{ tool_name: string | null; tool_args_summary: string | null }>(
        `SELECT tool_name, tool_args_summary
           FROM agent_run_steps
          WHERE org_id=$1 AND run_id=$2 AND kind='tool_call' AND tool_name IS NOT NULL
          ORDER BY seq`,
        [orgId, runId],
      );
      return rows.map((row) => ({ toolName: row.tool_name as string, toolArgsSummary: row.tool_args_summary }));
    });
  }

  async rejectAwaitingPermission(orgId: OrgId, runId: string): Promise<boolean> {
    return this.db.withTenant(orgId, async (session) => {
      const { rows } = await session.query(`UPDATE agent_runs
        SET status='cancelled', error_code=NULL, ended_at=now(),
            cancel_requested_at=COALESCE(cancel_requested_at,now()),
            pending_tool_name=NULL, pending_args_summary=NULL,
            pending_permission_request_id=NULL, pending_interrupt=NULL,
            pending_tool_call_id=NULL, pending_tool_args_digest=NULL,
            pending_grant_scope=NULL, pending_decision=NULL, pending_edited_args=NULL
        WHERE org_id=$1 AND id=$2 AND status='awaiting_tool_permission' RETURNING id`, [orgId, runId]);
      return rows.length === 1;
    });
  }

  async requestCancellation(orgId: OrgId, runId: string): Promise<"cancel_requested" | "cancelled" | null> {
    return this.db.withTenant(orgId, async (s) => {
      const { rows } = await s.query<{ status: string }>("SELECT status FROM agent_runs WHERE org_id=$1 AND id=$2 FOR UPDATE", [orgId, runId]);
      const status = rows[0]?.status;
      if (status === "cancelled") return "cancelled";
      if (status === "running") {
        await s.query("UPDATE agent_runs SET cancel_requested_at=COALESCE(cancel_requested_at,now()) WHERE org_id=$1 AND id=$2", [orgId, runId]);
        return "cancel_requested";
      }
      if (status !== "queued" && status !== "paused" && status !== "awaiting_tool_permission") return null;
      await s.query("UPDATE agent_runs SET status='cancelled',error_code=NULL,ended_at=now(),cancel_requested_at=COALESCE(cancel_requested_at,now()) WHERE org_id=$1 AND id=$2", [orgId, runId]);
      return "cancelled";
    });
  }

  async cancelAtCheckpoint(orgId: OrgId, runId: string): Promise<boolean> {
    return this.db.withTenant(orgId, async (s) => {
      const { rows } = await s.query("UPDATE agent_runs SET status='cancelled',error_code=NULL,ended_at=now() WHERE org_id=$1 AND id=$2 AND status='running' AND cancel_requested_at IS NOT NULL RETURNING id", [orgId, runId]);
      return rows.length === 1;
    });
  }

  async pauseAtCheckpoint(orgId: OrgId, runId: string): Promise<"paused" | "cancelled" | null> {
    return this.db.withTenant(orgId, async (session) => {
      // The row update is the arbitration boundary. A cancel accepted before this
      // checkpoint wins even when the remote interruption was originally user_pause.
      const { rows } = await session.query<{ status: "paused" | "cancelled" }>(`UPDATE agent_runs
        SET status=CASE WHEN cancel_requested_at IS NOT NULL THEN 'cancelled' ELSE 'paused' END,
            error_code=NULL,
            paused_at=CASE WHEN cancel_requested_at IS NOT NULL THEN NULL ELSE now() END,
            ended_at=CASE WHEN cancel_requested_at IS NOT NULL THEN now() ELSE NULL END,
            pause_requested_at=CASE WHEN cancel_requested_at IS NOT NULL THEN NULL ELSE pause_requested_at END
        WHERE org_id=$1 AND id=$2 AND status='running' RETURNING status`, [orgId, runId]);
      return rows[0]?.status ?? null;
    });
  }

  async isPausedAtCheckpoint(orgId: OrgId, runId: string): Promise<boolean> {
    return this.db.withTenant(orgId, async (session) => {
      const { rows } = await session.query<{ paused: boolean }>(
        "SELECT paused_at IS NOT NULL AS paused FROM agent_runs WHERE org_id=$1 AND id=$2", [orgId, runId]);
      return rows[0]?.paused === true;
    });
  }

  async resumeCheckpoint(orgId: OrgId, runId: string): Promise<boolean> {
    return this.db.withTenant(orgId, async (session) => {
      const { rows } = await session.query<{ id: string }>(
        `UPDATE agent_runs SET status='queued', checkpoint_resume=true, paused_at=NULL,
         pending_decision=NULL, error_code=NULL, ended_at=NULL, pause_requested_at=NULL
         WHERE org_id=$1 AND id=$2 AND paused_at IS NOT NULL
         AND status='paused' RETURNING id`, [orgId, runId],
      );
      return rows.length === 1;
    });
  }

  async appendExecutionEvent(orgId: OrgId, runId: string, event: ExecutionEventInput): Promise<void> {
    if (event.kind === "skill_activity") event = { ...event, fact: SkillActivityFact.parse(event.fact) };
    await this.db.withTenant(orgId, async (session) => {
      // Serialize event writers without blocking token receipt foreign-key checks.
      // FOR UPDATE would invert the receipt's org -> run lock order through the
      // event's org FK. No run key changes here; NO KEY UPDATE still excludes writers.
      await session.query("SELECT id FROM agent_runs WHERE org_id=$1 AND id=$2 FOR NO KEY UPDATE", [orgId, runId]);
      if (event.kind === "skill_activity") {
        const existing = await session.query<{same:boolean}>(
          `SELECT payload->'fact' = $4::jsonb AS same FROM agent_execution_events
           WHERE org_id=$1 AND run_id=$2 AND payload->>'kind'='skill_activity'
           AND payload->'fact'->>'factId'=$3 LIMIT 1`, [orgId,runId,event.fact.factId,JSON.stringify(event.fact)]);
        if (existing.rows[0]) {
          if (!existing.rows[0].same) throw new Error("SKILL_ACTIVITY_FACT_CONFLICT");
          return;
        }
      }
      await session.query(
        `INSERT INTO agent_execution_events (org_id,run_id,seq,payload)
         SELECT $1,$2,COALESCE(MAX(seq)+1,0),$3::jsonb FROM agent_execution_events
         WHERE org_id=$1 AND run_id=$2`, [orgId, runId, JSON.stringify(event)],
      );
    });
  }

  async readLegacyExecutionEvents(orgId:OrgId,runId:string):Promise<readonly ExecutionEvent[]> {
    return this.db.withTenant(orgId,async s=>{
      const run=(await s.query<{status:string;ended_at:Date|null}>(`SELECT status,ended_at FROM agent_runs r WHERE org_id=$1 AND id=$2 AND ${runPrivacyVisible("r")}
        AND NOT EXISTS(SELECT 1 FROM agent_execution_events e WHERE e.org_id=r.org_id AND e.run_id=r.id)`,[orgId,runId])).rows[0];
      if(!run) return [];
      const steps=(await s.query<StepRow & {seq:number}>(`SELECT * FROM agent_run_steps WHERE org_id=$1 AND run_id=$2 ORDER BY seq`,[orgId,runId])).rows;
      const deltas=(await s.query<{seq:number;text:string;created_at:Date}>(`SELECT seq,text,created_at FROM agent_run_deltas WHERE org_id=$1 AND run_id=$2 ORDER BY seq`,[orgId,runId])).rows;
      const terminal=(run.status==="succeeded" || run.status==="failed" || run.status==="cancelled") && run.ended_at ? {status:run.status as "succeeded"|"failed"|"cancelled",endedAt:run.ended_at.toISOString()} : undefined;
      return legacyExecutionEvents(runId,steps.map(row=>({seq:row.seq,kind:row.kind,status:row.status,startedAt:row.started_at.toISOString(),endedAt:row.ended_at.toISOString(),toolCallId:row.tool_call_id,toolName:row.tool_name,args:row.tool_args_summary,result:row.tool_result_summary})),deltas.map(row=>({seq:row.seq,text:row.text,createdAt:row.created_at.toISOString()})),terminal);
    });
  }

  async readExecutionEvents(orgId: OrgId, runId: string, afterSeq: number): Promise<readonly ExecutionEvent[]> {
    return this.db.withTenant(orgId, async (session) => {
      const { rows } = await session.query<{ seq: number; payload: Record<string, unknown>; created_at: Date }>(
        `SELECT seq,payload,created_at FROM agent_execution_events
         WHERE org_id=$1 AND run_id=$2 AND seq>$3
           AND EXISTS (SELECT 1 FROM agent_runs privacy_run WHERE privacy_run.org_id=$1 AND privacy_run.id=$2 AND ${runPrivacyVisible("privacy_run")}) ORDER BY seq LIMIT 1000`, [orgId, runId, afterSeq],
      );
      return rows.map((row) => ExecutionEvent.parse({ ...row.payload, runId, seq: row.seq, emittedAt: row.created_at.toISOString() }));
    });
  }

  async appendModelDelta(orgId: OrgId, delta: AppendedRunDelta): Promise<void> {
    await this.db.withTenant(orgId, async (s) => {
      await s.query(
        `INSERT INTO agent_run_deltas (id,org_id,run_id,seq,text)
         VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (org_id,run_id,seq) DO NOTHING`,
        [randomUUID(), orgId, delta.runId, delta.seq, delta.text],
      );
    });
  }

  async readModelDeltas(orgId: OrgId, runId: string, afterSeq: number): Promise<readonly RunDelta[]> {
    return this.db.withTenant(orgId, async (s) => {
      const { rows } = await s.query<{ seq: number; text: string; created_at: Date }>(
        `SELECT seq, text, created_at FROM agent_run_deltas
          WHERE org_id=$1 AND run_id=$2 AND seq > $3
            AND EXISTS (SELECT 1 FROM agent_runs privacy_run WHERE privacy_run.org_id=$1 AND privacy_run.id=$2 AND ${runPrivacyVisible("privacy_run")})
          ORDER BY seq ASC`,
        [orgId, runId, afterSeq],
      );
      return rows.map((r) => ({ seq: r.seq, text: r.text, createdAt: r.created_at.toISOString() }));
    });
  }

  async storeOutputAwaitingWriteback(
    orgId: OrgId,
    runId: string,
    output: {
      readonly text: string;
      readonly finalStepSeq: number;
      readonly files?: readonly RunOutputFile[];
    },
  ): Promise<void> {
    await this.db.withTenant(orgId, async (s) => {
      // #725: `model_called_seq` travels with the run so `commitWriteback`/
      // `appendWritebackFailure` can compute the writeback step's `seq` from the ACTUAL
      // terminal step, not the pre-#725 assumption that it is always `3`.
      await s.query(
        `UPDATE agent_runs
            SET status=CASE WHEN cancel_requested_at IS NOT NULL THEN 'cancelled' ELSE 'writeback_pending' END,
                ended_at=CASE WHEN cancel_requested_at IS NOT NULL THEN now() ELSE ended_at END,
                model_output=$3, model_called_seq=$4, model_output_files=$5::jsonb
          WHERE org_id=$1 AND id=$2 AND status='running'`,
        // #1624：没有产物时写入 `'[]'` —— 与该列的 DEFAULT 完全一致，所以没有沙箱端口
        // 的部署里这条 UPDATE 的结果与本次改动之前逐字节相同。
        [orgId, runId, output.text, output.finalStepSeq, JSON.stringify(output.files ?? [])],
      );
    });
  }

  /**
   * 2026-08-30 —— 见 `ports.ts` `AgentRunStore.reclaimStaleRunning` 的完整取证。一条
   * `UPDATE ... RETURNING`：只标记这一刻仍然是 `running` 且 `started_at` 早于阈值的行，
   * 不会误伤这期间刚好写回完成、状态已经翻走的行（`WHERE status='running'` 是原子判据，
   * 不是先 SELECT 再 UPDATE 的两步竞态）。复用 `failRun` 同一条 SQL 形状，不新起一套。
   */
  async reclaimStaleRunning(_orgId: OrgId, _olderThanMs: number): Promise<number> {
    // Expired execution is reconciled by PgRunRecovery, never killed or replayed here.
    return 0;
  }

  /** issue #2860 —— 见 `AgentRunStore.heartbeatRun`；只对仍在 `running` 的行写。 */
  async heartbeatRun(orgId: OrgId, runId: string): Promise<void> {
    await this.db.withTenant(orgId, async (s) => {
      await s.query(
        `UPDATE agent_runs SET heartbeat_at=now(),lease_expires_at=now()+($3::bigint * interval '1 millisecond') WHERE org_id=$1 AND id=$2 AND status='running'`,
        [orgId, runId, DEFAULT_STALE_RUNNING_THRESHOLD_MS],
      );
    });
  }

  // issue #3211 ①：`reason` 是「为什么」，与 `code`「哪一类终态」正交。缺席写 NULL——
  // 老调用点不写理由时，界面回落到只按 code 说话，与改动前逐字相同。
  async failRun(orgId: OrgId, runId: string, code: RunFailureCode, reason?: RunFailureReason, creditFailure?:RunProjection["creditFailure"]): Promise<void> {
    await this.db.withTenant(orgId, async (s) => {
      let safe:RunProjection['creditFailure'];
      if(creditFailure){
       if(code!=='CREDIT_REQUIRED')throw new Error('invalid_run_credit_failure');
       const value=CreditRequiredBody.parse(creditFailure);
       const row=(await s.query<{user_id:string}>(`SELECT m.author_id AS user_id FROM agent_runs r JOIN chat_messages m ON m.org_id=r.org_id AND m.id=r.input_message_id WHERE r.org_id=$1 AND r.id=$2`,[orgId,runId])).rows[0];
       const bound=ownedRunCreditFailure(new CreditConsumptionError('credit_required',value.ownerType,value.ownerId,undefined,value.reason),row?.user_id,orgId);
       if(!bound?.creditFailure){code='CREDIT_ACCOUNTING_UNAVAILABLE';}else safe=bound.creditFailure;
      }
      await s.query(
        `UPDATE agent_runs SET status='failed', error_code=$3, failure_reason=$4, credit_failure=$5::jsonb, ended_at=now()
          WHERE org_id=$1 AND id=$2 AND status NOT IN ('succeeded','failed','cancelled')`,
        [orgId, runId, code, reason ?? null,safe?JSON.stringify(safe):null],
      );
    });
  }

  async markAwaitingToolPermission(
    orgId: OrgId, runId: string,
    pending: {
      readonly toolName: string; readonly argsSummary: string | null; readonly interrupt?: RestorableInterrupt | null;
      readonly toolCallId?: string; readonly toolArgsDigest?: string; readonly grantScope?: string | null;
    },
  ): Promise<void> {
    await this.db.withTenant(orgId, async (s) => {
      // 只从 running 起跳（触发器同样拦，但这里显式写条件让意图可读；
      // 命中 0 行不是错——并发下 run 可能已被 failRun 收走，账本以先到者为准）。
      await s.query(
        `UPDATE agent_runs
            SET status='awaiting_tool_permission', pending_tool_name=$3, pending_args_summary=$4, pending_permission_request_id=gen_random_uuid(), pending_interrupt=$5::jsonb,
                pending_tool_call_id=$6, pending_tool_args_digest=$7, pending_tool_authorized_attempt=NULL, pending_decision=NULL, pending_grant_scope=$8
          WHERE org_id=$1 AND id=$2 AND status='running'`,
        [orgId, runId, pending.toolName, pending.argsSummary, pending.interrupt ? JSON.stringify(RestorableInterrupt.parse(pending.interrupt)) : null, pending.toolCallId ?? null, pending.toolArgsDigest ?? null, pending.grantScope ?? null],
      );
    });
  }

  /** issue #3420 —— 已授权的工具调用被内核再次中断时，网关代批后自动续跑（见
   *  `ports.ts` 该方法的完整取证，以及迁移 `20260911120000_authorized_tool_call_requeue.sql`
   *  为这条边补上的状态机许可）。pending_* 与人裁决之后留下的那组列逐字一致，
   *  executor 下一拍才能恢复那次被中断的调用。 */
  async requeueAuthorizedToolCall(
    orgId: OrgId, runId: string,
    pending: { readonly toolName: string; readonly argsSummary: string | null; readonly interrupt?: RestorableInterrupt | null; readonly toolCallId?: string; readonly toolArgsDigest?: string },
  ): Promise<boolean> {
    return this.db.withTenant(orgId, async (s) => {
      const updated = await s.query(
        `UPDATE agent_runs
            SET status='queued', pending_decision='approve', pending_tool_name=$3, pending_args_summary=$4,
                pending_permission_request_id=gen_random_uuid(), pending_interrupt=$5::jsonb,
                pending_tool_call_id=$6, pending_tool_args_digest=$7, pending_tool_authorized_attempt=NULL
          WHERE org_id=$1 AND id=$2 AND status='running'
          RETURNING id`,
        [orgId, runId, pending.toolName, pending.argsSummary,
          pending.interrupt ? JSON.stringify(RestorableInterrupt.parse(pending.interrupt)) : null,
          pending.toolCallId ?? null, pending.toolArgsDigest ?? null],
      );
      return updated.rows.length > 0;
    });
  }

  /** AG05 —— 见 `AgentRunStore.requeueToolCallWithResult`（迁移 `20260929140000_ag05_tool_result_requeue.sql`
   *  为这条 running → queued(edit) 边补上的状态机许可）。与 `requeueAuthorizedToolCall` 同一组 pending_* 列。 */
  async requeueToolCallWithResult(
    orgId: OrgId, runId: string,
    pending: { readonly toolName: string; readonly argsSummary: string | null; readonly interrupt?: RestorableInterrupt | null; readonly toolCallId?: string; readonly toolArgsDigest?: string },
    editedArgsJson: string,
  ): Promise<boolean> {
    return this.db.withTenant(orgId, async (s) => {
      const updated = await s.query(
        `UPDATE agent_runs
            SET status='queued', pending_decision='edit', pending_edited_args=$8, pending_tool_name=$3, pending_args_summary=$4,
                pending_permission_request_id=gen_random_uuid(), pending_interrupt=$5::jsonb,
                pending_tool_call_id=$6, pending_tool_args_digest=$7, pending_tool_authorized_attempt=NULL
          WHERE org_id=$1 AND id=$2 AND status='running'
          RETURNING id`,
        [orgId, runId, pending.toolName, pending.argsSummary,
          pending.interrupt ? JSON.stringify(RestorableInterrupt.parse(pending.interrupt)) : null,
          pending.toolCallId ?? null, pending.toolArgsDigest ?? null, editedArgsJson],
      );
      return updated.rows.length > 0;
    });
  }

  async decidePermissionRequest(orgId: OrgId, runId: string, permissionRequestId: string,
    decision: "once" | "run" | "forever" | "deny" | "reject" | "edit", userId: string, editedArgsJson?: string): Promise<boolean> {
    return this.db.withTenant(orgId, async (s) => {
      // issue #2999 C 组 —— `reject` 是终态边（status→failed, error_code→HITL_REJECTED），
      // 但此前它只清 `pending_decision`，把 `pending_tool_name` / `pending_args_summary` /
      // `pending_permission_request_id` / `pending_interrupt` 原样留在行上。`readRun`
      // （本文件 `pendingApproval:` 那段）**只看 `pending_tool_name` 是否为 null**，于是
      // 一个已经 failed 的 run 在 `GET /agent-runs/:id` 上仍然回一个非空 `pendingApproval`：
      // 前端据此继续渲染"等你确认"的表单，用户拒绝完还被同一个已死的请求追着问。
      // （`agent-task-planning-hitl.spec.ts:230` 断言的就是这条。）
      // 只在 reject 分支清：approve / edit / deny 会把 run 收回 `queued` 再执行，
      // executor 的 `claimQueued` 仍要读这几列去恢复那次工具调用（本文件 :177），
      // 在那些分支清掉等于把恢复所需的权威信息删了。
      // `RETURNING pending_tool_name` 因此在 reject 分支回 NULL——下面只有
      // run/forever 授权分支用它，reject 永远走不到那里。
      const updated = await s.query<{ pending_tool_name: string; pending_grant_scope: string | null }>(
        `UPDATE agent_runs SET status=CASE WHEN $4='reject' THEN 'cancelled' ELSE 'queued' END,
           pending_decision=CASE WHEN $4='reject' THEN NULL ELSE $4 END, pending_edited_args=$5,
           -- issue #3302：裁决历史落在拥有它的地方。这两列**只被这一条语句写**，
           -- 与它同一个 WHERE（同一次条件 UPDATE）：输了竞态的那一方一行都不动，
           -- 因此计数永远等于真正被接受过的裁决次数，不会被并发点击多加一次。
           -- 记的是**用户选的那一档原文**（$6），不是上面折叠给 executor 的
           -- pending_decision（once/run/forever 都会被折成 'approve'）——界面要说
           -- 「你上次选的是仅本次允许」，折叠过的值说不出这句话。
           permission_decision_count=permission_decision_count+1,
           last_permission_decision=$6,
           -- issue #3310 ① / ③：**这一条**中断被裁决的留痕，append-only。
           -- 为什么不能事后从 pending_* 反推：那几列只是"当下待决的那一条"，同一条 run
           -- 的下一次 markAwaitingToolPermission 会原地覆盖它们（人类实测里就是开始
           -- 生成画布那一次），于是刚被确认的那张卡片当场失去它的全部事实来源。
           -- 与计数同一条条件 UPDATE、同一个 WHERE：输了竞态的那一方一条都不追加。
           -- reject 分支同样追加——那一次也确实发生过（下方几列把 pending_* 清成 NULL 是
           -- 给 executor 看的，不该连"发生过"一起抹掉）。
           resolved_approvals=resolved_approvals || jsonb_build_object(
             'permissionRequestId', pending_permission_request_id,
             'toolName', pending_tool_name,
             'interrupt', pending_interrupt,
             'editedArgs', $5::text,
             'decision', $6::text,
             -- uiux-r3 #4.5：升级裁决要在线程里留「谁、何时、对哪件事」的记录（AG06 已裁决卡）。
             'argsSummary', pending_args_summary,
             'decidedBy', $7::text,
             'decidedAt', now()
           ),
           error_code=CASE WHEN $4='reject' THEN NULL ELSE error_code END,
           ended_at=CASE WHEN $4='reject' THEN now() ELSE ended_at END,
           cancel_requested_at=CASE WHEN $4='reject' THEN COALESCE(cancel_requested_at,now()) ELSE cancel_requested_at END,
           pending_tool_name=CASE WHEN $4='reject' THEN NULL ELSE pending_tool_name END,
           pending_args_summary=CASE WHEN $4='reject' THEN NULL ELSE pending_args_summary END,
           pending_permission_request_id=CASE WHEN $4='reject' THEN NULL ELSE pending_permission_request_id END,
           pending_interrupt=CASE WHEN $4='reject' THEN NULL ELSE pending_interrupt END,
           pending_tool_call_id=CASE WHEN $4='reject' THEN NULL ELSE pending_tool_call_id END,
           pending_tool_args_digest=CASE WHEN $4='reject' THEN NULL ELSE pending_tool_args_digest END,
           -- issue #3440：寻址字段随 pending_* 同一批清（reject 分支），非 reject 分支同样
           -- 原样保留——与 pending_tool_name 等其余"当下待决"列同一条纪律，理由同上。
           pending_grant_scope=CASE WHEN $4='reject' THEN NULL ELSE pending_grant_scope END
         WHERE org_id=$1 AND id=$2 AND status='awaiting_tool_permission'
           AND pending_permission_request_id=$3::uuid RETURNING pending_tool_name, pending_grant_scope`,
        [orgId, runId, permissionRequestId, ["deny", "reject", "edit"].includes(decision) ? decision : "approve", editedArgsJson ?? null, decision, userId],
      );
      const row = updated.rows[0];
      if (!row) return false;
      if (decision === "run" || decision === "forever") {
        // issue #3440 —— (skill_name, tool_name) 授权寻址：`pending_grant_scope` 非空时
        // （四个锁定文档 skill 的可归因调用）用收紧后的地址写授权，不是裸 `pending_tool_name`
        // ——否则批准 pdf-create 会连带放行同一 run 里其它 L2 skill（#3221 的同一种漏洞）。
        // 其余工具/skill（`pending_grant_scope` 为 NULL）行为与本 feature 之前逐字相同。
        await s.query(
          `INSERT INTO tool_permission_grants
             (id,org_id,scope,run_id,tool_name,granted_by_user_id,granted_at)
           VALUES (gen_random_uuid(),$1,$2,$3,$4,$5,now()) ON CONFLICT DO NOTHING`,
          [orgId, decision, decision === "run" ? runId : null, row.pending_grant_scope ?? row.pending_tool_name,
            decision === "forever" ? userId : null],
        );
      }
      return true;
    });
  }

  async approveAndRequeue(orgId: OrgId, runId: string, permissionRequestId?: string): Promise<boolean> {
    return this.db.withTenant(orgId, async (s) => {
      // → queued 而非 → running：executor 的 claimQueued 只领 queued，置 running
      // 等于造一个永远没人执行的 run。重新入队让既有领取/并发语义原样生效。
      const updated = await s.query(
        `UPDATE agent_runs
            SET status='queued', pending_decision='approve'
          WHERE org_id=$1 AND id=$2 AND status='awaiting_tool_permission'
            AND ($3::uuid IS NULL OR pending_permission_request_id=$3::uuid)
          RETURNING id`,
        [orgId, runId, permissionRequestId ?? null],
      );
      return updated.rows.length > 0;
    });
  }

  async editAndRequeue(orgId: OrgId, runId: string, editedArgsJson: string): Promise<boolean> {
    return this.db.withTenant(orgId, async (s) => {
      // 与 approveAndRequeue 同一条边、同一套竞态语义；单语句同写 pending_decision
      // 与 pending_edited_args——两列永远一起出现，'edit' 行缺参数只能是数据损坏。
      const updated = await s.query(
        `UPDATE agent_runs
            SET status='queued', pending_decision='edit', pending_edited_args=$3
          WHERE org_id=$1 AND id=$2 AND status='awaiting_tool_permission'
          RETURNING id`,
        [orgId, runId, editedArgsJson],
      );
      return updated.rows.length > 0;
    });
  }

  async denyAndRequeue(orgId: OrgId, runId: string, permissionRequestId?: string): Promise<boolean> {
    return this.db.withTenant(orgId, async (s) => {
      // 与 approveAndRequeue 同一条边、同一套竞态语义——拒绝也重新入队而不是直接
      // failRun：execute-run 据此让 provider 发 resume:{decision:"reject"}，内核收到
      // 拒绝结果后自己调整后续计划，不是判定整个 run 失败（R3 步骤 6）。
      const updated = await s.query(
        `UPDATE agent_runs
            SET status='queued', pending_decision='deny'
          WHERE org_id=$1 AND id=$2 AND status='awaiting_tool_permission'
            AND ($3::uuid IS NULL OR pending_permission_request_id=$3::uuid)
          RETURNING id`,
        [orgId, runId, permissionRequestId ?? null],
      );
      return updated.rows.length > 0;
    });
  }

  claimWritebackPending(orgId: OrgId, limit: number): Promise<readonly PendingWriteback[]> {
    return this.db.withTenant(orgId, async (s) => {
      // No status change, so this is a SELECT rather than a claiming UPDATE: `succeeded` is
      // not reachable until the message is durable, so there is no intermediate state to
      // move the row into. Two executors picking the same run up is SAFE and tested --
      // `chat_messages_agent_run_idx` decides which one writes the message, and the loser
      // reads the winner's row back. Adding a lock here would be a second mechanism
      // guarding the fact that index already guards.
      const result = await s.query<{
        id: string; thread_id: string; input_message_id: string;
        agent_id: string; model_output: string; writeback_attempts: number;
        model_output_files: readonly RunOutputFile[] | null;
        cited_sources: readonly RunCitation[] | null;
      }>(
        `SELECT id, thread_id, input_message_id, agent_id, model_output, writeback_attempts,
                model_output_files, cited_sources
           FROM agent_runs
          WHERE org_id=$1 AND status='writeback_pending' AND model_output IS NOT NULL
          ORDER BY created_at, id
          LIMIT $2`,
        [orgId, limit],
      );
      return result.rows.map((row) => ({
        runId: row.id,
        threadId: row.thread_id,
        inputMessageId: row.input_message_id,
        agentId: row.agent_id,
        text: row.model_output,
        attempts: row.writeback_attempts,
        // #1624：列有 `DEFAULT '[]'`，但历史行与任何读不到的情况一律折成空数组——
        // "没有产物"是安全的默认，猜一个文件名会让写回去挂一个不存在的附件。
        files: row.model_output_files ?? [],
        // #4227：`wx_cite` 在本 run 上记下的引用，折叠重复后按首次出现编号 1..n。
        citations: numberRunCitations(row.cited_sources),
      }));
    });
  }

  /**
   * #4227 —— `wx_cite` 的 run 引用账本。一条 UPDATE：只在 `running` 态追加，已有 key 不重复
   * 追加（重复引用在记录时就折叠），返回追加后全部 key 的顺序，供工具回报角标编号。
   */
  appendRunCitations(orgId: OrgId, runId: string, items: readonly RunCitation[]): Promise<readonly string[] | null> {
    return this.db.withTenant(orgId, async (s) => {
      const r = await s.query<{ keys: string[] | null }>(
        `UPDATE agent_runs
            SET cited_sources = cited_sources || COALESCE((
              SELECT jsonb_agg(x ORDER BY o) FROM jsonb_array_elements($3::jsonb) WITH ORDINALITY AS t(x, o)
               WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(agent_runs.cited_sources) e WHERE e->>'key' = x->>'key')
            ), '[]'::jsonb)
          WHERE org_id=$1 AND id=$2 AND status='running'
          RETURNING ARRAY(SELECT e->>'key' FROM jsonb_array_elements(cited_sources) WITH ORDINALITY AS t(e, o) ORDER BY o) AS keys`,
        [orgId, runId, JSON.stringify(items)],
      );
      const row = r.rows[0];
      return row ? (row.keys ?? []) : null;
    });
  }

  commitWriteback(
    orgId: OrgId,
    input: {
      readonly runId: string; readonly threadId: string; readonly inputMessageId: string;
      readonly agentId: string; readonly text: string; readonly startedAt: string;
      readonly endedAt: string; readonly outputDigest: string;
      readonly files?: readonly RunOutputFile[];
    },
  ): Promise<{ readonly messageId: string }> {
    // ONE transaction: the message, the step and the terminal status commit together or
    // not at all. §6 requires `succeeded` to be unreachable before the message is durable;
    // doing the status update in a second transaction would open a window where a client
    // polling `GET /agent-runs/:runId` is told to stop polling and then finds no reply.
    return this.db.withTenant(orgId, async (s) => {
      const inserted = await s.query<{ id: string }>(
        `INSERT INTO chat_messages
           (id,org_id,thread_id,author_kind,author_id,agent_id,body,
            agent_run_id,reply_to_message_id,visibility_scope,raw_transcript)
         SELECT $1,$2,$3,'agent',$4,$4,$5,$6,$7,m.visibility_scope,m.raw_transcript
           FROM chat_messages m WHERE m.org_id=$2 AND m.thread_id=$3 AND m.id=$7
         ON CONFLICT DO NOTHING
         RETURNING id`,
        [randomUUID(), orgId, input.threadId, input.agentId, input.text,
          input.runId, input.inputMessageId],
      );
      // Empty RETURNING means the unique index rejected this attempt, i.e. a concurrent or
      // earlier attempt already wrote the reply. §6: "a unique `agentRunId` constraint
      // makes retry return the existing message" -- so read it, never insert a variant.
      const messageId = inserted.rows[0]?.id ?? (await s.query<{ id: string }>(
        `SELECT id FROM chat_messages
          WHERE org_id=$1 AND agent_run_id=$2 AND author_kind='agent'`,
        [orgId, input.runId],
      )).rows[0]!.id;

      // `model_called_seq + 1 + retry_count` (#725, generalizing #519's `4 + retry_count`):
      // the step log is append-only, so a retry's writeback cannot overwrite the exhausted
      // attempt's `failed` step -- with a fixed offset the ON CONFLICT below would silently
      // DROP the success and leave a succeeded run whose only writeback step says it
      // failed. `model_called_seq` (default `3`, #725's migration) is what makes this
      // reproduce the exact old `4 + retry_count` numbers for every run whose terminal
      // `model_called` step was never anything but `3` -- only a tool-calling run's larger
      // stored value moves the writeback step's `seq` correspondingly. Still read from the
      // run rather than MAX(seq)+1, for the same reason #519 chose that: concurrent
      // attempts within ONE generation must compute the SAME target seq so they collapse
      // to a single row instead of a live-changing MAX letting two land as different rows.
      await s.query(
        `INSERT INTO agent_run_steps
           (id,org_id,run_id,seq,kind,status,started_at,ended_at,input_digest,output_digest)
         VALUES ($1,$2,$3,
                 (SELECT model_called_seq + 1 + retry_count FROM agent_runs
                   WHERE org_id=$2 AND id=$3),
                 'chat_writeback','succeeded',$4::timestamptz,$5::timestamptz,
                 $6,$6)
         ON CONFLICT (org_id,run_id,seq) DO NOTHING`,
        [randomUUID(), orgId, input.runId, input.startedAt, input.endedAt,
          input.outputDigest],
      );

      /*
       * #1624 —— 沙箱产出的文件挂成**这条助手消息的附件**，与消息、步骤、终态在
       * 同一个事务里。分开写会产生一条说"文件见附件"却没有附件的回复。
       *
       * ⚠ 幂等靠一次 `NOT EXISTS` 自查而不是 `ON CONFLICT`：`chat_message_attachments`
       *   的主键是随机 id，`(message_id, storage_ref)` 上没有唯一索引（那张表的既有语义
       *   允许同一个文件被挂到多条消息上）。写回是**有界重试**的，第二次尝试拿到的是
       *   同一条已存在的 `messageId`（见上面 RETURNING 为空那段），若无此判断就会给
       *   同一条消息挂上两份同一个文件。
       */
      for (const file of input.files ?? []) {
        await s.query(
          `INSERT INTO chat_message_attachments
             (id,org_id,thread_id,message_id,storage_ref,filename,mime,bytes)
           SELECT $1,$2,$3,$4,$5,$6,$7,$8
            WHERE NOT EXISTS (
              SELECT 1 FROM chat_message_attachments
               WHERE org_id=$2 AND message_id=$4 AND storage_ref=$5)`,
          [randomUUID(), orgId, input.threadId, messageId,
            file.objectKey, file.name, file.mime, file.sizeBytes],
        );
      }

      await registerRunArtifacts(s, { orgId, runId: input.runId, threadId: input.threadId, messageId, files: input.files ?? [] });

      // Guarded on the current status so the loser of a race is a no-op rather than an
      // illegal `succeeded -> succeeded` write against the transition trigger.
      await s.query(
        `UPDATE agent_runs SET status='succeeded', ended_at=now()
          WHERE org_id=$1 AND id=$2 AND status='writeback_pending'`,
        [orgId, input.runId],
      );
      return { messageId };
    });
  }

  async recordWritebackAttempt(orgId: OrgId, runId: string): Promise<number> {
    return this.db.withTenant(orgId, async (s) => {
      const result = await s.query<{ writeback_attempts: number }>(
        `UPDATE agent_runs SET writeback_attempts = writeback_attempts + 1
          WHERE org_id=$1 AND id=$2 AND status='writeback_pending'
        RETURNING writeback_attempts`,
        [orgId, runId],
      );
      return result.rows[0]?.writeback_attempts ?? 0;
    });
  }

  async appendWritebackFailure(
    orgId: OrgId,
    input: { readonly runId: string; readonly startedAt: string; readonly endedAt: string },
  ): Promise<void> {
    await this.db.withTenant(orgId, async (s) => {
      // Same generation-scoped seq as `commitWriteback` (#519, generalized by #725 -- see
      // that query's own comment), for the same reason: a second exhaustion after a retry
      // is a NEW failed step, not an overwrite of the first.
      await s.query(
        `INSERT INTO agent_run_steps
           (id,org_id,run_id,seq,kind,status,started_at,ended_at,failure_code)
         VALUES ($1,$2,$3,
                 (SELECT model_called_seq + 1 + retry_count FROM agent_runs
                   WHERE org_id=$2 AND id=$3),
                 'chat_writeback','failed',$4::timestamptz,$5::timestamptz,
                 'CHAT_WRITEBACK_FAILED')
         ON CONFLICT (org_id,run_id,seq) DO NOTHING`,
        [randomUUID(), orgId, input.runId, input.startedAt, input.endedAt],
      );
    });
  }

  /**
   * #519's reopening, as ONE statement.
   *
   * The `WHERE` is the retryability predicate: only an exhausted CHAT writeback with its
   * stored output still present. `model_output` is left untouched -- the retry writes back
   * the answer the single model call produced, never a new one -- and the transition trigger
   * refuses the move if any of that is violated, so this is not the only line holding it.
   */
  async reopenForWritebackRetry(orgId: OrgId, runId: string): Promise<boolean> {
    return this.db.withTenant(orgId, async (s) => {
      const result = await s.query<{ id: string }>(
        `UPDATE agent_runs
            SET status='writeback_pending', error_code=NULL, writeback_attempts=0,
                retry_count=retry_count+1, ended_at=NULL
          WHERE org_id=$1 AND id=$2 AND status='failed'
            AND error_code='CHAT_WRITEBACK_FAILED' AND model_output IS NOT NULL
        RETURNING id`,
        [orgId, runId],
      );
      return result.rows.length > 0;
    });
  }

  findLocator(orgId: OrgId, runId: string): Promise<RunLocator | null> {
    return this.db.withTenant(orgId, async (s) => {
      const result = await s.query<{ thread_id: string; project_id: string }>(
        `SELECT r.thread_id, t.project_id
           FROM agent_runs r JOIN chat_threads t ON t.id=r.thread_id AND t.org_id=r.org_id
          WHERE r.org_id=$1 AND r.id=$2`,
        [orgId, runId],
      );
      const row = result.rows[0];
      return row ? { threadId: row.thread_id, projectId: row.project_id } : null;
    });
  }

  /** Phase 14 F11 -- see `AgentRunStore.findRequesterUserId`'s own doc. Same join `claimQueued`
   * uses to derive `ClaimedAgentRun.requesterUserId` (`m.author_id` off the triggering message). */
  findRequesterUserId(orgId: OrgId, runId: string): Promise<string | null> {
    return this.db.withTenant(orgId, async (s) => {
      const result = await s.query<{ author_id: string }>(
        `SELECT m.author_id
           FROM agent_runs r JOIN chat_messages m ON m.id=r.input_message_id AND m.org_id=r.org_id
          WHERE r.org_id=$1 AND r.id=$2 AND m.author_kind='human' AND m.thread_id=r.thread_id`,
        [orgId, runId],
      );
      return result.rows[0]?.author_id ?? null;
    });
  }

  /** DA-19g -- see `AgentRunStore.findAwaitingToolPermissionRunId`'s own doc for why the AG-UI
   * bridge needs this lookup at all (its resume request carries a thread id, not a run id). */
  findAwaitingToolPermissionRunId(orgId: OrgId, threadId: string): Promise<string | null> {
    return this.db.withTenant(orgId, async (s) => {
      const result = await s.query<{ id: string }>(
        `SELECT id FROM agent_runs
          WHERE org_id=$1 AND thread_id=$2 AND status='awaiting_tool_permission'
          ORDER BY created_at DESC LIMIT 1`,
        [orgId, threadId],
      );
      return result.rows[0]?.id ?? null;
    });
  }

  /**
   * uiux-r3 #4.5 —— AG06 升级裁决的留痕（`resolved_approvals` 里 toolName = escalate_matter 的那几条），
   * 投影成「谁、同意/驳回、说明、何时」；决定人显示名取自 credentials。解析不出的条目诚实地跳过。
   */
  private async readResolvedEscalations(orgId: OrgId, raw: unknown): Promise<NonNullable<RunProjection["resolvedEscalations"]>> {
    const entries = (Array.isArray(raw) ? raw : []).flatMap((entry) => {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) return [];
      const record = entry as Record<string, unknown>;
      if (record.toolName !== ESCALATE_TOOL_NAME || typeof record.editedArgs !== "string") return [];
      let decided: z.infer<typeof EscalateDecision>;
      try {
        const parsed = EscalateDecision.safeParse(JSON.parse(record.editedArgs));
        if (!parsed.success) return [];
        decided = parsed.data;
      } catch { return []; }
      return [{
        permissionRequestId: typeof record.permissionRequestId === "string" ? record.permissionRequestId : null,
        argsSummary: typeof record.argsSummary === "string" ? record.argsSummary : null,
        decision: decided.decision,
        text: decided.decision === "resolve" ? decided.decisionText : decided.reason,
        decidedByUserId: typeof record.decidedBy === "string" ? record.decidedBy : null,
        decidedAt: typeof record.decidedAt === "string" ? new Date(record.decidedAt).toISOString() : null,
      }];
    });
    if (entries.length === 0) return [];
    const ids = [...new Set(entries.flatMap((e) => (e.decidedByUserId ? [e.decidedByUserId] : [])))];
    const names = new Map<string, string>();
    if (ids.length > 0) {
      await this.db.withTenant(orgId, async (s) => {
        const r = await s.query<{ user_id: string; display_name: string | null }>(
          `SELECT user_id, display_name FROM credentials WHERE user_id = ANY($1::text[])`, [ids],
        );
        for (const row of r.rows) if (row.display_name) names.set(row.user_id, row.display_name);
      });
    }
    return entries.map(({ decidedByUserId, ...rest }) => ({
      ...rest,
      decidedBy: decidedByUserId ? { userId: decidedByUserId, displayName: names.get(decidedByUserId) ?? null } : null,
    }));
  }

  async readRun(orgId: OrgId, runId: string): Promise<Guarded<RunProjection> | null> {
    const found = await this.db.withTenant(orgId, async (s) => {
      const run = await s.query<RunRow>(
        `SELECT r.id, r.thread_id, t.project_id, r.input_message_id, r.agent_id,
                r.agent_version_id, r.skill_version_ids, r.model_provider, r.model_id,
                r.status, r.error_code, r.failure_reason,r.credit_failure, r.created_at, r.cancel_requested_at, r.recovery_diagnostic, reply.id AS result_message_id,
                r.pending_tool_name, r.pending_args_summary, r.pending_permission_request_id, r.pending_interrupt,
                r.permission_decision_count, r.last_permission_decision,
                r.pending_decision, r.pending_edited_args, r.resolved_approvals
           FROM agent_runs r
           JOIN chat_threads t ON t.id=r.thread_id AND t.org_id=r.org_id
           LEFT JOIN chat_messages reply
             ON reply.agent_run_id=r.id AND reply.org_id=r.org_id AND reply.author_kind='agent'
          WHERE r.org_id=$1 AND r.id=$2 AND ${runPrivacyVisible("r")}`,
        [orgId, runId],
      );
      const row = run.rows[0];
      if (row === undefined) return null;
      // #742 Gap 1: `agent_run_steps` is append-only, so an in-progress tool call and its
      // later terminal outcome are TWO rows sharing `tool_call_id`, not one row updated in
      // place (see `AppendedRunStep.toolCallId`'s own doc). Collapse each `tool_call_id`
      // group here to the row a client should actually see: the terminal one once it
      // exists, else the `in_progress` one while it's still pending. Rows with no
      // `tool_call_id` (every non-`tool_call` step, and any `tool_call` step whose
      // provider never supplied one) are each their own group via `COALESCE(..., id)`, so
      // this changes nothing for them -- identical to the pre-#742 one-row-per-call shape.
      //
      // DA-19g fix -- the outer ORDER BY must sort by the group's FIRST seq
      // (`group_seq`/`MIN(seq)`), never by the picked (terminal) row's own `seq`. A HITL
      // resume appends the terminal row for an already-announced call with a NEW seq
      // (`resumeStepSeqBase`/`max_step_seq` above always continues past whatever came
      // before), so sorting by the terminal row's own seq silently reorders that step to
      // the TAIL of the list the moment it resolves -- past `agui-bridge.ts`
      // `pollAguiRunToOutcome`'s position-based "already reported" cursor
      // (`initialReportedStepCount`), which re-announces it a second time
      // (`agui-bridge-hitl.test.ts`'s "resume 请求把 run 续跑到 succeeded" case: a
      // duplicate `STEP_STARTED` for the approval tool call). Sorting by the group's first
      // seq keeps the step pinned at the position it was ORIGINALLY announced at --
      // `rn = 1`'s row-picking (terminal content once it exists) is unchanged.
      const steps = await s.query<StepRow>(
        `SELECT kind,status,started_at,ended_at,input_digest,output_digest,failure_code,
                tool_name,tool_args_summary,tool_result_summary,planning_note,tool_call_id
           FROM (
             SELECT *,
               ROW_NUMBER() OVER (
                 PARTITION BY COALESCE(tool_call_id, id)
                 ORDER BY (status <> 'in_progress') DESC, seq DESC
               ) AS rn,
               MIN(seq) OVER (PARTITION BY COALESCE(tool_call_id, id)) AS group_seq
             FROM agent_run_steps WHERE org_id=$1 AND run_id=$2
           ) collapsed
          WHERE rn = 1
          ORDER BY group_seq, started_at`,
        [orgId, runId],
      );
      return { row, steps: steps.rows };
    });
    if (found === null) return null;
    const parsedCredit=CreditRequiredBody.safeParse(found.row.credit_failure);
    const projection: RunProjection = {
      ...(found.row.status==='failed'&&found.row.error_code==='CREDIT_REQUIRED'&&parsedCredit.success?{creditFailure:parsedCredit.data}:{}),
      runId: found.row.id,
      threadId: found.row.thread_id,
      inputMessageId: found.row.input_message_id,
      agentId: found.row.agent_id,
      agentVersionId: found.row.agent_version_id,
      skillVersionIds: toStringArray(found.row.skill_version_ids),
      modelProvider: found.row.model_provider,
      modelId: found.row.model_id,
      status: found.row.status as RunLifecycleStatus,
      cancelRequestedAt: found.row.cancel_requested_at?.toISOString() ?? null,
      recoveryDiagnostic: found.row.recovery_diagnostic ?? null,
      failureReason: (found.row.failure_reason as RunFailureReason | null) ?? null,
      error: found.row.error_code as RunFailureCode | null,
      resultMessageId: found.row.result_message_id,
      steps: found.steps.map((step) => ({
        kind: step.kind as AppendedRunStep["kind"],
        status: step.status as AppendedRunStep["status"],
        startedAt: step.started_at.toISOString(),
        endedAt: step.ended_at.toISOString(),
        inputDigest: step.input_digest,
        outputDigest: step.output_digest,
        failureCode: step.failure_code as RunFailureCode | null,
        toolName: step.tool_name,
        toolArgsSummary: step.tool_args_summary,
        toolResultSummary: step.tool_result_summary,
        planningNote: step.planning_note,
        // #742 Gap 1: `tool_call_id` was only needed to COLLAPSE rows in the query above --
        // it stops here, see `RunProjection.steps`'s own doc for why it never reaches the
        // public contract.
      })),
      createdAt: found.row.created_at.toISOString(),
      /*
       * issue #3296 —— `pendingApproval` 的门是 **status**，不是 `pending_tool_name` 是否为空。
       *
       * `decidePermissionRequest`（本文件 :564）在 approve / edit / deny 三个分支上**刻意保留**
       * `pending_tool_name` / `pending_args_summary` / `pending_permission_request_id` /
       * `pending_interrupt`——executor 的 `claimQueued`（本文件 :165）要读它们才恢复得了那次
       * 工具调用，清掉等于把恢复所需的权威信息删了。而 `claimQueued` 把 run 置 `running` 时
       * 同样不清这几列。于是此前这里只判 `pending_tool_name === null`，裁决之后一直到 run 落
       * 终态（含 `succeeded`），`GET /agent-runs/:id` 都在宣称「有一个待决请求」，而且回的正是
       * **刚刚已经被裁决掉的那一个**。
       *
       * 实测（run 34416935580 的 `chat-path-coverage` 证据包，B6 用例 trace.zip 逐次应答）：
       *   178989  POST /decision           → 200, status=queued,   pendingApproval=confirm_task_intent
       *   179100…190637（连续 25 次 / 11.5 秒）→ 200, status=running,  pendingApproval=confirm_task_intent
       *   191584  第二次中断真的到了        → 200, status=awaiting_tool_permission, pendingApproval=fill_run_params
       * 中间那 11.5 秒里服务端没有任何待决请求，权威读却句句相反。用户可见后果就是 #3244 ①
       * （提交过的确认卡片又回来）与 #3186（照界面再点一次，`decideAgentRun` 先验 status 已不是
       * `awaiting_tool_permission`，直接抛冲突 = 「点了没反应」）。
       *
       * ⚠ 修的是**投影**，不是存储：这几列一个字节不动（同文件的反证用例逐列断言它们仍在），
       * `claimQueued` 的恢复路径因此完全不受影响。
       *
       * ⚠ 同一事实的另一处声明——`pg-plan-ledger-repository.ts` 的 `getLatestRun`（:214）——
       * 早就带着这道 status 门，注释逐字点名同一个残留。两处从此判据一致；改一处而不改另一处
       * 就是把它重新漂移开。
       */
      pendingApproval: found.row.status !== "awaiting_tool_permission"
        || found.row.pending_tool_name === null || found.row.pending_tool_name === undefined
        ? null
        : { toolName: found.row.pending_tool_name, argsSummary: found.row.pending_args_summary ?? null, permissionRequestId: found.row.pending_permission_request_id ?? null, interrupt: found.row.pending_interrupt ?? null },
      /*
       * issue #3302 —— 「这条 run 上已经问过几次授权、上次选了哪档」的**唯一事实源**。
       *
       * 此前它只活在 `restored-run-approval.tsx` 的一个 `useState` 里，而那个组件的挂载门
       * 是 `status === 'awaiting_tool_permission'`：同一条 run 的两次中断之间整段是
       * `running` ⇒ 组件卸载 ⇒ 计数清零 ⇒ 第二次授权弹窗上 `history.count > 0` 恒假 ⇒
       * #3212 ② 那句「这是本次任务里第 N 次请求授权」**从未真正交付过**。
       * 与 pendingApproval 那段是同一类病：同一事实声明在两处，而其中一处会在**正确**的
       * 时刻丢失。这里把它交回拥有它的那一侧。
       *
       * `count` 与 `pendingApproval` 无关，任何状态下都如实回（刷新、换标签页、冷启动读到的
       * 都是同一个数）——它描述的是这条 run 的历史，不是当下有没有待决请求。
       */
      permissionDecisions: {
        count: Number(found.row.permission_decision_count ?? 0),
        last: (found.row.last_permission_decision ?? null) as RunProjection["permissionDecisions"]["last"],
      },
      /*
       * issue #3310 ① / ③ —— 「哪些中断已经被裁决过、当时被采纳的是哪一份参数」是**服务端
       * 拥有**的事实，此前只活在前端两个会在正确时刻丢失的活信号里（完整取证见契约
       * `AgentRunView.resolvedApprovals` 头注与 `20260911050000` 迁移）。
       *
       * 直接投影 append-only 的 `resolved_approvals`，不从 `pending_*` 反推：那几列只是
       * 「当下待决的那一条」，下一次 `markAwaitingToolPermission` 就把它们覆盖了。
       *
       * `interrupt` 在这里合入当时被采纳的编辑值（`decided-interrupt.ts`）——记录画的是
       * **用户按下确认的那一份**，不是模型最初的提案（#3310 ②）。合不上一律回落原提案。
       * 老行（迁移前就存在的 run）这个数组是空的：读不出历史时就诚实地什么都不说，
       * 绝不凭 `permission_decision_count` 编一条记录出来。
       */
      resolvedApprovals: (Array.isArray(found.row.resolved_approvals) ? found.row.resolved_approvals : [])
        .flatMap((entry) => {
          if (!entry || typeof entry !== "object" || Array.isArray(entry)) return [];
          const record = entry as Record<string, unknown>;
          const parsed = RestorableInterrupt.safeParse(record.interrupt);
          if (!parsed.success) return [];
          return [{
            permissionRequestId: typeof record.permissionRequestId === "string" ? record.permissionRequestId : null,
            toolName: parsed.data.toolName,
            interrupt: applyEditedInterruptArgs(parsed.data, record.editedArgs),
            decision: (typeof record.decision === "string" ? record.decision : null) as RunProjection["permissionDecisions"]["last"],
          }];
        }),
    };
    const escalations = await this.readResolvedEscalations(orgId, found.row.resolved_approvals);
    if (escalations.length > 0) (projection as { resolvedEscalations?: RunProjection["resolvedEscalations"] }).resolvedEscalations = escalations;
    // The thread's project is the object the Chat decision is made against (see
    // `resolve-visibility.ts`), so it is the ref this projection travels under.
    return guard({ kind: "project", id: found.row.project_id }, projection);
  }

  /**
   * #709 multi-turn context. Row comparison `(created_at, id) < (created_at, id)` on the
   * subquery, not a plain `created_at < $timestamp`: two messages inserted within the same
   * clock tick (real under load, and routine in tests that insert fixtures back to back)
   * would otherwise be ordered arbitrarily by Postgres and could let the CURRENT input
   * message leak into its own history. `id` is a `randomUUID()` insertion-order tiebreaker
   * nowhere else in this file, but it is the same tiebreaker `findMessages`/`claimQueued`'s
   * sibling queries already use (`ORDER BY created_at, id`).
   *
   * The inner `ORDER BY ... DESC LIMIT $4` takes the MOST RECENT `limit` prior messages;
   * the outer re-sort puts that window back into chronological order, which is the shape
   * `execute-run.ts` needs (oldest of the kept window first) without asking Postgres to
   * hand back an entire long-lived thread just to slice it in application code.
   *
   * A `beforeMessageId` that does not resolve (wrong thread, or simply not found) makes the
   * subquery return no row, and `< NULL` is never true in SQL -- the outer query returns
   * zero rows rather than throwing. That is the deliberate "found nothing" contract this
   * method's own doc comment on `AgentRunStore` describes.
   */
  async readThreadHistory(
    orgId: OrgId,
    threadId: string,
    beforeMessageId: string,
    limit: number,
  ): Promise<readonly ThreadHistoryMessage[]> {
    if (limit <= 0) return [];
    return this.db.withTenant(orgId, async (s) => {
      // V9-b 前置 A（#970）：每条历史消息顺带聚合它的附件元数据（filename/mime），让模型
      // 看到历史里「那条消息带了文件」。附件内容不在这里（那是 B/anydoc）。
      // F154 L2：outer SELECT 也带上 id——L2 的增量摘要判定要知道「读回的这批消息，哪些已经
      // 被 thread_context_state.summarized_through_id 覆盖过」，没有 id 就分不出新旧。
      const result = await s.query<{ id: string; author_kind: string; body: string; attachments: unknown }>(
        `SELECT id, author_kind, body, attachments FROM (
           SELECT cm.author_kind, cm.body, cm.created_at, cm.id,
                  ${attachmentsAggSql("cm.id")} AS attachments
             FROM chat_messages cm
            WHERE cm.org_id=$1 AND cm.thread_id=$2 AND ${chatPrivacyVisible("cm")}
              AND (cm.created_at, cm.id) < (
                SELECT created_at, id FROM chat_messages WHERE org_id=$1 AND id=$3
              )
            ORDER BY cm.created_at DESC, cm.id DESC
            LIMIT $4
         ) recent
         ORDER BY created_at ASC, id ASC`,
        [orgId, threadId, beforeMessageId, limit],
      );
      return result.rows
        .map((row): ThreadHistoryMessage | null => {
          const attachments = toAttachmentMeta(row.attachments);
          // 附件字段只在真有附件时挂上（保持「空/缺省 = 没有附件」的读法，也让既有断言不被
          // 一个恒空数组搅动）。
          const withAtt = attachments.length > 0 ? { attachments } : {};
          if (row.author_kind === "human") return { role: "user", content: row.body, id: row.id, ...withAtt };
          if (row.author_kind === "agent") return { role: "assistant", content: row.body, id: row.id, ...withAtt };
          // No third `author_kind` exists in this schema today (see the CHECK on
          // `chat_messages`); skipping rather than throwing keeps a future value from
          // turning "read some history" into "fail the whole run" for an enhancement
          // this run's correctness never depended on.
          return null;
        })
        .filter((m): m is ThreadHistoryMessage => m !== null);
    });
  }

  async durableMemoryDisabled(orgId: OrgId, threadId: string): Promise<boolean> {
    return this.db.withTenant(orgId,async s => (await s.query(`SELECT 1 FROM aidt_chat_privacy WHERE org_id=$1 AND thread_id=$2`,[orgId,threadId])).rows.length > 0);
  }

  async readThreadContextState(orgId: OrgId, threadId: string): Promise<ThreadContextState | null> {
    return this.db.withTenant(orgId, async (s) => {
      const result = await s.query<{
        summary: string;
        summarized_through_id: string | null;
        summarized_through_at: Date | string | null;
        version: number;
      }>(
        `SELECT summary, summarized_through_id, summarized_through_at, version
           FROM thread_context_state
          WHERE org_id=$1 AND thread_id=$2
            AND NOT EXISTS (SELECT 1 FROM aidt_chat_privacy p WHERE p.org_id=$1 AND p.thread_id=$2)`,
        [orgId, threadId],
      );
      const row = result.rows[0];
      if (row === undefined) return null;
      return {
        summary: row.summary,
        summarizedThroughId: row.summarized_through_id,
        // timestamptz → ISO 串（pg 驱动回 Date；也容忍已是串的情况）。
        summarizedThroughAt:
          row.summarized_through_at === null
            ? null
            : new Date(row.summarized_through_at).toISOString(),
        version: row.version,
      };
    });
  }

  async upsertThreadContextState(
    orgId: OrgId,
    threadId: string,
    state: {
      readonly summary: string;
      readonly summarizedThroughId: string | null;
      readonly summarizedThroughAt: string | null;
      readonly expectedVersion: number;
    },
  ): Promise<boolean> {
    return this.db.withTenant(orgId, async (s) => {
      // 乐观并发的单条原子写：
      //   · 首次（无行，expectedVersion=0）→ INSERT，version 落 1；
      //   · 增量（有行）→ ON CONFLICT DO UPDATE，但 **仅当现存 version = expectedVersion**，
      //     version 自增 1；撞并发（version 已变）→ WHERE 不满足 → 0 行受影响 → 回 false。
      // 竞态的首次并发：先到者 INSERT version=1，后到者走 ON CONFLICT、其 WHERE version=0 对不上
      // 现存的 1 → 0 行 → false。全程不静默覆盖别人的写。
      const result = await s.query<{ thread_id: string }>(
        `INSERT INTO thread_context_state
           (thread_id, org_id, summary, summarized_through_id, summarized_through_at, version, updated_at)
         SELECT $1, $2, $3, $4, $5, 1, now()
         WHERE NOT EXISTS (SELECT 1 FROM aidt_chat_privacy p WHERE p.org_id=$2 AND p.thread_id=$1)
         ON CONFLICT (thread_id) DO UPDATE
           SET summary = EXCLUDED.summary,
               summarized_through_id = EXCLUDED.summarized_through_id,
               summarized_through_at = EXCLUDED.summarized_through_at,
               version = thread_context_state.version + 1,
               updated_at = now()
         WHERE thread_context_state.version = $6
         RETURNING thread_id`,
        [
          threadId, orgId, state.summary, state.summarizedThroughId,
          state.summarizedThroughAt, state.expectedVersion,
        ],
      );
      return result.rows.length > 0;
    });
  }

  /**
   * Phase 14 F15 -- see `AgentRunStore.readRunTranscriptSteps`'s own doc for the contract
   * this implements (RUN_NOT_FOUND via `null`, raw ungrouped ledger, kind scope).
   */
  async readRunTranscriptSteps(orgId: OrgId, runId: string): Promise<readonly TranscriptStep[] | null> {
    return this.db.withTenant(orgId, async (s) => {
      // Existence check is separate from the steps query on purpose: a run that exists but
      // has not reached `model_called`/`tool_call` yet (still `queued`/building context)
      // must come back as an EMPTY transcript, not RUN_NOT_FOUND -- those are different
      // facts ("nothing to show yet" vs. "no such run") and `getRunTranscript` needs to
      // tell them apart.
      const run = await s.query<{ id: string }>(
        `SELECT id FROM agent_runs r WHERE org_id=$1 AND id=$2 AND ${runPrivacyVisible("r")}`,
        [orgId, runId],
      );
      if (run.rows.length === 0) return null;

      const steps = await s.query<{
        id: string; kind: string; ended_at: Date;
        input_full_content_enc: string | null; output_full_content_enc: string | null;
      }>(
        `SELECT id, kind, ended_at, input_full_content_enc, output_full_content_enc
           FROM agent_run_steps
          WHERE org_id=$1 AND run_id=$2 AND kind IN ('model_called','tool_call')
          ORDER BY seq`,
        [orgId, runId],
      );
      return steps.rows.map((row): TranscriptStep => {
        const kind: TranscriptStep["kind"] = row.kind === "model_called" ? "model_call" : "tool_call";
        const createdAt = row.ended_at.toISOString();
        // I-4: `fullContent` is null iff `decryptStatus === "unreadable"`. A row with BOTH
        // columns NULL never had full content captured (this cut's `tool_call` scope gap, or
        // a pre-F15 historical row) -- there is no third contract state for "never
        // recorded" distinct from "cannot decrypt", so this is the honest mapping: we
        // cannot show it either way. See `AgentRunStore.readRunTranscriptSteps`'s doc and
        // this repository's own header note in `appendStep`.
        if (row.input_full_content_enc === null && row.output_full_content_enc === null) {
          return { runStepId: row.id, kind, decryptStatus: "unreadable", fullContent: null, createdAt };
        }
        const decryptedInput = row.input_full_content_enc === null
          ? null : this.cipher?.decrypt(row.input_full_content_enc) ?? null;
        const decryptedOutput = row.output_full_content_enc === null
          ? null : this.cipher?.decrypt(row.output_full_content_enc) ?? null;
        // A column that WAS stored but failed to come back (wrong/rotated/missing key,
        // tampered ciphertext -- E3) makes the whole step unreadable. I-4 forbids a
        // half-lit `fullContent` that silently drops just the side that failed.
        const inputFailed = row.input_full_content_enc !== null && decryptedInput === null;
        const outputFailed = row.output_full_content_enc !== null && decryptedOutput === null;
        if (inputFailed || outputFailed) {
          return { runStepId: row.id, kind, decryptStatus: "unreadable", fullContent: null, createdAt };
        }
        return {
          runStepId: row.id,
          kind,
          decryptStatus: "ok",
          fullContent: JSON.stringify({ input: decryptedInput, output: decryptedOutput }),
          createdAt,
        };
      });
    });
  }
}
