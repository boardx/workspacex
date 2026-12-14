import { isSkillVisibleTo } from "../../domain/skill/visibility-scope";
import { SKILL_LISTING_JOIN, SKILL_VISIBILITY_COLUMNS, skillRequesterTeam, visibleSkillVersionIds, type SkillListingVisibility } from "../skill/wave2-skill-visibility";
import { chatPrivacyVisible, chatPrivacyState } from "./aidt-chat-privacy";
import type {AidtNativeAgents} from "../../application/agent/aidt-native-agent";
import {attachmentExtractionPresentation} from "../../application/chat/attachment-extraction-presentation";
import { agentSkillScopeForStableName } from "../../domain/agent/skill-scope";
import { sameRunSkillScope } from "../../application/chat/agent-skill-scope";
import { PUBLISHED_AGENT_IN_SCOPE, PUBLISHED_AGENT_ENABLED, PUBLISHED_AGENT_VERSION_MATCH } from "../agent/published-agent-sql";
import { QueuedMessageNotReadyError, prepareAidtMessageSelector, sameAcceptedMessagePayload } from "../../application/chat/message-command-ports";
import type { AidtContextSelector } from "@repo/contracts/aidt-run-context";
import type { AidtContextActor, AidtMessageAcceptancePort } from "../../application/aidt-run-context/ports";
import { AidtContextError } from "../../application/aidt-run-context/errors";
import type { ArtifactContinuationContext } from "@repo/contracts/artifacts-steering";
import { createHash, randomUUID } from "node:crypto";
import type { DatabasePort, TenantSession } from "../../application/ports/database.port";
import type { OrgId } from "../../domain/org-id";
import { guard } from "../../application/security/permission-filter";
import type {
  AcceptedHumanMessage, AcceptMessageOutcome, ChatMessageCommandRepository, MessageAttachment,
  DefaultAgentResolver, MessagePageRow, PublishedAgentReader, PublishedAgentSnapshot,
} from "../../application/chat/message-command-ports";
import { agentDefaults } from "@repo/contracts";
import { IMAGE_GEN_AGENT_PROVIDER } from "../../application/agent/ensure-image-gen-agent";
import { DEEP_RESEARCH_AGENT_PROVIDER } from "../../application/agent/ensure-deep-research-agent";
import { OrgCoreModelError,type OrgCoreModelAvailability,type OrgCoreModelState } from "../../application/model/org-core-model-ports";
import { readOrgCoreModelIn,coreModelScopedDb,sameCoreModelBinding } from "../model/pg-org-core-model-repository";
import { resolveDeepAgentModel } from "../agent/pg-default-agent-repository";
import { DEEP_AGENT_PROVIDER_NAME } from "../agent-run/deep-agent-model-provider";
import { AttachmentNotPendingError } from "../../application/chat/message-command-ports";

interface AcceptedDbRow {
  id: string; thread_id: string; author_id: string; body: string; client_message_id: string;
  skill_scope: "agent_pins" | "general" | null;
  requested_agent_id: string; created_at: Date; agent_run_id: string; status: string;
  aidt_selector_hash: string | null;
  attachment_ids?: string[];
}

function accepted(row: AcceptedDbRow): AcceptedHumanMessage {
  return {
    skillScope: row.skill_scope,
    id: row.id, threadId: row.thread_id, authorId: row.author_id, text: row.body,
    clientMessageId: row.client_message_id, requestedAgentId: row.requested_agent_id,
    createdAt: row.created_at.toISOString(), agentRunId: row.agent_run_id, runStatus: "queued",
    ...(row.aidt_selector_hash != null ? { aidtSelectorHash: row.aidt_selector_hash, attachmentIds: row.attachment_ids ?? [] } : {}),
  };
}

async function findAcceptedIn(
  s: TenantSession,
  orgId: OrgId,
  input: { threadId: string; actorId: string; clientMessageId: string },
): Promise<AcceptedHumanMessage | null> {
  const result = await s.query<AcceptedDbRow>(
    `SELECT m.id, m.thread_id, m.author_id, m.body, m.client_message_id::text,
            m.requested_agent_id, m.created_at, r.id AS agent_run_id, r.status, r.skill_scope,
            r.aidt_selector_hash,
            ARRAY(SELECT a.id FROM chat_message_attachments a
              WHERE a.org_id=m.org_id AND a.message_id=m.id ORDER BY a.id) AS attachment_ids
       FROM chat_messages m JOIN agent_runs r ON r.input_message_id=m.id AND r.org_id=m.org_id
      WHERE m.org_id=$1 AND m.thread_id=$2 AND ${chatPrivacyVisible("m")} AND m.author_id=$3 AND m.client_message_id=$4::uuid`,
    [orgId, input.threadId, input.actorId, input.clientMessageId],
  );
  return result.rows[0] ? accepted(result.rows[0]) : null;
}

export class PgChatMessageCommandRepository implements ChatMessageCommandRepository {
  constructor(private readonly db: DatabasePort,private readonly coreModels?:OrgCoreModelAvailability,
    private readonly aidtAcceptance?: AidtMessageAcceptancePort,private readonly nativeAidtAgents?:Pick<AidtNativeAgents,"accepts">) {}

  private aidtActor(orgId: OrgId, input: { projectId: string | null; threadId: string; actorId: string }): AidtContextActor {
    if (input.projectId === null) throw new AidtContextError("AIDT_CONTEXT_NOT_AVAILABLE");
    return { orgId, userId: input.actorId, projectId: input.projectId, threadId: input.threadId };
  }

  private aidtPort(): AidtMessageAcceptancePort {
    if (!this.aidtAcceptance) throw new AidtContextError("AIDT_CONTEXT_UNAVAILABLE");
    return this.aidtAcceptance;
  }

  private async revalidateAcceptedIn(s: TenantSession, orgId: OrgId,
    input: { projectId: string | null; threadId: string; actorId: string }, row: AcceptedHumanMessage | null) {
    if (row?.aidtSelectorHash != null) {
      await this.aidtPort().revalidateAcceptedIn(s, this.aidtActor(orgId, input), {
        runId: row.agentRunId, selectorHash: row.aidtSelectorHash,
      });
    }
  }

  async findAccepted(
    orgId: OrgId,
    input: { projectId: string | null; threadId: string; actorId: string; clientMessageId: string },
  ) {
    const row = await this.db.withTenant(orgId, async s => {
      const existing = await findAcceptedIn(s, orgId, input);
      await this.revalidateAcceptedIn(s, orgId, input, existing);
      return existing;
    });
    // #594：ref 的 id 只是 Guarded 的描述性元数据（discloseDecided 不查它），
    // 个人线程没有真实 projectId 时用一个恒无绑定行的合成 id，同 resolve-visibility.ts 的先例。
    return guard({ kind: "project", id: input.projectId ?? `personal:${input.actorId}` }, row);
  }

  async accept(
    orgId: OrgId,
    input: {
      projectId: string | null; threadId: string; actorId: string; clientMessageId: string; text: string;
      selectedAgentId: string; messageId: string; runId: string; snapshot: PublishedAgentSnapshot;
      aidtContext?: AidtContextSelector;
      attachmentIds?: readonly string[];
      artifactContinuation?: ArtifactContinuationContext;
      queuedMessageId?: string;
      /** issue #3405 —— 带入来源 run id，见端口上的文档。 */
      carriedOverFromRunId?: string;
    },
  ) {
    const aidt = prepareAidtMessageSelector(input.aidtContext);
    const outcome = await this.db.withTenant(orgId, async (s): Promise<AcceptMessageOutcome> => {
      // JSON is an unambiguous composite key and contains no NUL byte (PostgreSQL text rejects NUL).
      if (input.actorId) {
        await s.query("SELECT set_config('app.current_user_id', $1, true)", [input.actorId]);
      }
      const key = JSON.stringify([orgId, input.threadId, input.actorId, input.clientMessageId]);
      await s.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [key]);
      const replay = await findAcceptedIn(s, orgId, input);
      if (replay) {
        await this.revalidateAcceptedIn(s, orgId, input, replay);
        if (sameAcceptedMessagePayload(replay, { ...input, aidtSelectorHash: aidt?.hash })
          && sameRunSkillScope(replay.skillScope, input.snapshot.skillScope)) return { kind: "replay", accepted: replay };
        if (aidt || replay.aidtSelectorHash != null) throw new AidtContextError("AIDT_CONTEXT_CONFLICT");
        return { kind: "conflict" };
      }
      let runSnapshot = input.snapshot;
      let prepared: Awaited<ReturnType<AidtMessageAcceptancePort["prepareIn"]>> | undefined;
      if (aidt) {
        const actor = this.aidtActor(orgId, input);
        const managedNative = runSnapshot.skillScope === "agent_pins" && runSnapshot.skillVersionIds.length === 1
          && await this.nativeAidtAgents?.accepts(orgId,runSnapshot.agentId,runSnapshot.agentVersionId) === true;
        if (actor.projectId !== aidt.selector.projectId || (runSnapshot.skillScope !== "general" && !managedNative)) {
          throw new AidtContextError("AIDT_CONTEXT_NOT_AVAILABLE");
        }
        // The AIDT port takes project -> organization/member -> thread locks using
        // THIS session. The thread lock below is then reentrant, never inverted.
        prepared = await this.aidtPort().prepareIn(s, actor, aidt.selector, {
          runId: input.runId, inputMessageId: input.messageId,
          skillVersionIds: runSnapshot.skillVersionIds, skillScope: runSnapshot.skillScope,
        });
        if (prepared.selectorHash !== aidt.hash || prepared.snapshot.focus.skillVersionId !== prepared.focusSkillVersionId
          || !runSnapshot.skillVersionIds.includes(prepared.focusSkillVersionId)
          || (managedNative && runSnapshot.skillVersionIds[0] !== prepared.focusSkillVersionId)) {
          throw new AidtContextError("AIDT_CONTEXT_SNAPSHOT_MISMATCH");
        }
        runSnapshot = { ...runSnapshot, skillVersionIds: [prepared.focusSkillVersionId] };
      }
      // Serialize queue consumption with every normal acceptance on this thread.
      if (aidt) {
        const locked = await s.query<{ project_id: string | null; archived: boolean }>(
          `SELECT id,project_id,archived FROM chat_threads WHERE org_id=$1 AND id=$2 FOR UPDATE`, [orgId,input.threadId]);
        if (locked.rows[0]?.project_id !== input.projectId || locked.rows[0]?.archived !== false) {
          throw new AidtContextError("AIDT_CONTEXT_NOT_AVAILABLE");
        }
      } else {
        await s.query(`SELECT id FROM chat_threads WHERE org_id=$1 AND id=$2 FOR UPDATE`, [orgId,input.threadId]);
      }
      if (input.queuedMessageId) {
        const ready = await s.query(`SELECT q.id FROM thread_message_queue q
          WHERE q.org_id=$1 AND q.thread_id=$2 AND q.id=$3::uuid AND q.actor_id=$4
            AND q.id=$5::uuid AND q.body=$6 AND q.agent_id=$7 AND q.status='pending'
            AND NOT EXISTS (SELECT 1 FROM thread_message_queue older WHERE older.org_id=q.org_id AND older.thread_id=q.thread_id AND older.status='pending' AND older.sequence<q.sequence)
            AND NOT EXISTS (SELECT 1 FROM agent_runs r WHERE r.org_id=q.org_id AND r.thread_id=q.thread_id AND r.status NOT IN ('succeeded','failed','cancelled'))
          FOR UPDATE OF q`, [orgId,input.threadId,input.queuedMessageId,input.actorId,input.clientMessageId,input.text,input.selectedAgentId]);
        if (!ready.rows.length) throw new QueuedMessageNotReadyError();
      }
      // Ordinary conversations use system configuration unless the organization selected a custom model.
      // Specialized image/research runtimes retain their own model protocols. Replay returns above.
      let core:OrgCoreModelState|undefined;
      const ordinary=input.snapshot.modelProvider!==IMAGE_GEN_AGENT_PROVIDER&&input.snapshot.modelProvider!==DEEP_RESEARCH_AGENT_PROVIDER;
      // New ordinary runs inherit current system configuration unless explicitly customized.
      // Replay returned above; persisted agent versions and historical runs remain immutable.
      const systemDefault=ordinary?resolveDeepAgentModel():null;
      if(ordinary){
        await s.query("SELECT pg_advisory_xact_lock(hashtext($1))",[String(orgId)]);
        // Personal/local containers use the system default and cannot configure an organization override.
        const kind=(await s.query<{kind:string}>("SELECT kind FROM organizations WHERE id=$1",[orgId])).rows[0]?.kind;
        if(kind==='organization'){
          const selected=await readOrgCoreModelIn(s,orgId);
          if(selected.selection){
            const binding=await this.coreModels?.resolve(orgId,selected.selection.modelId,input.actorId,coreModelScopedDb(s,orgId));
            if(!binding||!sameCoreModelBinding(binding,selected.selection))throw new OrgCoreModelError("CORE_MODEL_UNAVAILABLE");
            core=selected;
          }
        }
      }
      const inserted = await s.query<{ created_at: Date }>(
        `INSERT INTO chat_messages
           (id,org_id,thread_id,author_kind,author_id,body,client_message_id,requested_agent_id,carried_over_from_run_id)
         VALUES ($1,$2,$3,'human',$4,$5,$6::uuid,$7,$8)
         RETURNING created_at`,
        [input.messageId, orgId, input.threadId, input.actorId, input.text,
          input.clientMessageId, input.selectedAgentId, input.carriedOverFromRunId ?? null],
      );
      await s.query(
        `INSERT INTO agent_runs
           (id,org_id,thread_id,input_message_id,agent_id,agent_version_id,skill_version_ids,
            model_provider,model_id,status,skill_scope,aidt_selector_hash)
         VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,'queued',$10,$11)`,
        [input.runId, orgId, input.threadId, input.messageId, runSnapshot.agentId,
          runSnapshot.agentVersionId, JSON.stringify(runSnapshot.skillVersionIds),
          core?.selection?(runSnapshot.modelProvider===DEEP_AGENT_PROVIDER_NAME&&systemDefault?.provider===DEEP_AGENT_PROVIDER_NAME?DEEP_AGENT_PROVIDER_NAME:core.selection.modelProvider):(systemDefault?.provider??runSnapshot.modelProvider),
          core?.selection?.runtimeModelId??systemDefault?.modelId??runSnapshot.modelId, runSnapshot.skillScope ?? null, aidt?.hash ?? null],
      );
      if (aidt && prepared) {
        await this.aidtPort().persistIn(s, this.aidtActor(orgId, input), {
          runId: input.runId, inputMessageId: input.messageId, selectorHash: aidt.hash, snapshot: prepared.snapshot,
        });
      }
      if(core?.selection){
        const binding=core.selection;
        await s.query(`INSERT INTO agent_run_core_model_snapshots(org_id,run_id,selection_version,model_id,model_provider,runtime_model_id,config_revision,private_connection_id,selected_by)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,[orgId,input.runId,core.version,binding.modelId,binding.modelProvider,binding.runtimeModelId,binding.configRevision,binding.privateConnectionId,input.actorId]);
      }
      if (input.queuedMessageId) {
        await s.query(`UPDATE thread_message_queue SET status='dispatched',run_id=$3
          WHERE org_id=$1 AND id=$2::uuid AND status='pending'`, [orgId,input.queuedMessageId,input.runId]);
      }
      if (input.artifactContinuation) {
        const ctx = input.artifactContinuation;
        const linked = await s.query<{ run_id: string }>(`INSERT INTO agent_run_artifact_context(org_id,run_id,artifact_id,based_on_version)
          SELECT $1,$2,a.id,$4 FROM agent_artifacts a JOIN agent_artifact_versions v
            ON v.org_id=a.org_id AND v.artifact_id=a.id AND v.version=$4
          WHERE a.org_id=$1 AND a.id=$3 AND a.thread_id=$5 RETURNING run_id`,
        [orgId,input.runId,ctx.artifactId,ctx.basedOnVersion,input.threadId]);
        if (linked.rows.length !== 1) throw new Error("ARTIFACT_VERSION_NOT_FOUND");
      }
      // #414 delta §5: `accepted` is the run's first append-only step, and acceptance is
      // where it happens -- inside this same transaction. Writing it later, when the
      // executor claims the run, would leave a queued run showing an empty step list and
      // make "accepted" a claim about a moment nothing recorded.
      await s.query(
        `INSERT INTO agent_run_steps
           (id,org_id,run_id,seq,kind,status,started_at,ended_at,input_digest)
         VALUES ($1,$2,$3,1,'accepted','succeeded',$4::timestamptz,$4::timestamptz,$5)`,
        [randomUUID(), orgId, input.runId, inserted.rows[0]!.created_at.toISOString(),
          createHash("sha256").update(input.text).digest("hex")],
      );
      // #946 · V9-a F151：把 pending 附件挂到本消息上——**同一事务**内 set message_id。
      // WHERE 同时约束 thread_id + message_id IS NULL：不属本线程 / 已挂过别的消息 / 不存在
      // 的 id 都不匹配，更新数 < 期望数 ⇒ 抛错回滚整条消息写入（消息与挂附件原子）。
      // 并发两条消息抢同一 pending 行时，PG 行锁串行化：先提交者置上 message_id，后者更新数
      // 不足 ⇒ 同样回滚（不会双挂）。
      if (input.attachmentIds && input.attachmentIds.length > 0) {
        const updated = await s.query<{ id: string }>(
          `UPDATE chat_message_attachments
              SET message_id = $1
            WHERE org_id = $2 AND thread_id = $3 AND message_id IS NULL AND cancelled_at IS NULL
              AND id = ANY($4::text[])
          RETURNING id`,
          [input.messageId, orgId, input.threadId, input.attachmentIds],
        );
        // 更新数 = 去重后期望数才算全挂上；否则有 id 不合格 ⇒ 抛错回滚整条消息。
        if (updated.rows.length !== input.attachmentIds.length) throw new AttachmentNotPendingError();
      }
      return {
        kind: "created",
        accepted: {
          id: input.messageId, threadId: input.threadId, authorId: input.actorId,
          text: input.text, clientMessageId: input.clientMessageId,
          requestedAgentId: input.selectedAgentId,
          createdAt: inserted.rows[0]!.created_at.toISOString(),
          agentRunId: input.runId, runStatus: "queued", skillScope: input.snapshot.skillScope ?? null,
          ...(aidt ? { aidtSelectorHash: aidt.hash, attachmentIds: input.attachmentIds ?? [] } : {}),
        },
      };
    });
    return guard({ kind: "project", id: input.projectId ?? `personal:${input.actorId}` }, outcome);
  }

  async attachmentsByMessage(
    orgId: OrgId,
    messageIds: readonly string[],
  ): Promise<ReadonlyMap<string, readonly MessageAttachment[]>> {
    const out = new Map<string, MessageAttachment[]>();
    if (messageIds.length === 0) return out;
    await this.db.withTenant(orgId, async (s) => {
      const r = await s.query<{
        message_id: string; id: string; filename: string; mime: string; bytes: string; created_at: Date; extraction_status?:string; extraction_error?:string|null;
      }>(
        `SELECT message_id, id, filename, mime, bytes, created_at, extraction_status, extraction_error
           FROM chat_message_attachments
          WHERE org_id = $1 AND message_id = ANY($2::text[])
          ORDER BY created_at ASC, id ASC`,
        [orgId, messageIds],
      );
      for (const row of r.rows) {
        const list = out.get(row.message_id) ?? [];
        // bytes 是 bigint（pg 回字符串）——转成 number（≤25MB 远在安全整数内）。
        list.push({
          id: row.id, filename: row.filename, mime: row.mime,
          bytes: Number(row.bytes), createdAt: row.created_at.toISOString(), ...attachmentExtractionPresentation(row.extraction_status,row.extraction_error),
        });
        out.set(row.message_id, list);
      }
    });
    return out;
  }

  async page(
    orgId: OrgId,
    input: {
      projectId: string | null; threadId: string;
      after: { createdAt: string; messageId: string } | null; limit: number;
    },
  ) {
    const page = await this.db.withTenant(orgId, async (s) => {
      const privacy = await chatPrivacyState(s,orgId,input.threadId);
      const result = await s.query<{
        id: string; author_kind: "human" | "agent"; author_id: string; agent_id: string | null;
        body: string; client_message_id: string | null; agent_run_id: string | null;
        reply_to_message_id: string | null; raw_transcript: boolean;
        visibility_scope: string | null; created_at: Date;
      }>(
        // #1805：chat_messages.agent_run_id 只在 author_kind='agent' 时写入（写回幂等索引
        // 就是拿这条语义定的，见 20260804060000_wave2_chat_message_acceptance.sql:16-18），
        // 所以人类消息这一列在 DB 里恒为 NULL——但触发它的那个 run 仍然可查：
        // agent_runs.input_message_id 是 NOT NULL + UNIQUE(org_id, input_message_id)，
        // 一条人类消息至多对应一个 run。COALESCE 回填后，人类消息也能带出它触发的 runId，
        // 前端才有办法在页面刷新/重连后凭这个字段恢复轮询（而不是只信内存 state）。
        `SELECT m.id,m.author_kind,m.author_id,m.agent_id,m.body,m.client_message_id::text,
                COALESCE(m.agent_run_id, r.id) AS agent_run_id,
                m.reply_to_message_id,m.raw_transcript,m.visibility_scope,m.created_at
           FROM chat_messages m
           LEFT JOIN agent_runs r ON r.org_id = m.org_id AND r.input_message_id = m.id
          WHERE m.org_id=$1 AND m.thread_id=$2 AND ${chatPrivacyVisible("m")}
            AND ($3::timestamptz IS NULL OR (m.created_at,m.id) > ($3::timestamptz,$4::text))
          ORDER BY m.created_at ASC, m.id ASC LIMIT $5`,
        [orgId, input.threadId, input.after?.createdAt ?? null,
          input.after?.messageId ?? null, input.limit + 1],
      );
      const hasMore = result.rows.length > input.limit;
      return {
        ...privacy,
        hasMore,
        rows: result.rows.slice(0, input.limit).map((row): MessagePageRow => ({
          id: row.id, authorKind: row.author_kind, authorId: row.author_id,
          agentId: row.agent_id, text: row.body, clientMessageId: row.client_message_id,
          agentRunId: row.agent_run_id, replyToMessageId: row.reply_to_message_id,
          rawTranscript: row.raw_transcript, visibilityScope: row.visibility_scope,
          createdAt: row.created_at.toISOString(),
        })),
      };
    });
    return guard({ kind: "project", id: input.projectId ?? `personal:${input.threadId}` }, page);
  }
}

/**
 * Narrow #417 consumer adapter. Until #417 lands, absent catalog tables fail closed as an
 * unknown/unpublished Agent; no message/run write has happened at that point.
 */
export class PgPublishedAgentReader implements PublishedAgentReader, DefaultAgentResolver {
  private readonly schema: string;

  constructor(private readonly db: DatabasePort, schema = "public") {
    if (!/^[a-z_][a-z0-9_]*$/.test(schema)) throw new Error("invalid_agent_catalog_schema");
    this.schema = schema;
  }

  resolvePublished(orgId: OrgId, agentId: string, viewerUserId?: string): Promise<PublishedAgentSnapshot | null> {
    return this.db.withTenant(orgId, async (s) => {
      if (viewerUserId) {
        await s.query("SELECT set_config('app.current_user_id', $1, true)", [viewerUserId]);
      }
      const tables = await s.query<{ ready: boolean }>(
        "SELECT to_regclass($1) IS NOT NULL AND to_regclass($2) IS NOT NULL AS ready",
        [`${this.schema}.agents`, `${this.schema}.agent_versions`],
      );
      if (!tables.rows[0]?.ready) return null;
      const result = await s.query<SkillListingVisibility & {
        agent_id: string; agent_version_id: string; skill_version_ids: unknown;
        model_provider: string; model_id: string; instructions: string; stable_name: string | null;
      }>(
        `SELECT a.id AS agent_id, v.id AS agent_version_id, v.skill_version_ids,
                v.model_provider, v.model_id, v.instructions, a.stable_name,
                COALESCE(cl.scope,CASE WHEN a.visibility='仅某组' THEN 'team-only' ELSE 'org-wide' END) AS visibility,
                cl.owner_team_id
           FROM "${this.schema}".agents a JOIN "${this.schema}".agent_versions v
             ON ${PUBLISHED_AGENT_VERSION_MATCH}
           LEFT JOIN capability_listings cl ON cl.kind='agent' AND cl.id=a.id AND cl.org_id=$1
          WHERE ${PUBLISHED_AGENT_IN_SCOPE} AND a.id=$2 AND ${PUBLISHED_AGENT_ENABLED} AND COALESCE(cl.enabled,true)`,
        [orgId, agentId],
      );
      const row = result.rows[0];
      if (!row || !Array.isArray(row.skill_version_ids) ||
          !row.skill_version_ids.every((id) => typeof id === "string")) return null;
      const teamId = row.visibility === "team-only" || row.skill_version_ids.length > 0
        ? await skillRequesterTeam(s, orgId, viewerUserId) : null;
      if (!isSkillVisibleTo({ visibility: row.visibility, ownerTeamId: row.owner_team_id, requesterTeamId: teamId })) return null;
      if (row.skill_version_ids.length > 0) {
        const pins = await s.query<SkillListingVisibility & { version_id: string }>(
          `SELECT v.id AS version_id, ${SKILL_VISIBILITY_COLUMNS}
             FROM "${this.schema}".skill_versions v JOIN "${this.schema}".skills sk ON sk.id=v.skill_id
             ${SKILL_LISTING_JOIN}
            WHERE v.id=ANY($1::text[])`, [row.skill_version_ids],
        );
        const visible = new Set(visibleSkillVersionIds(pins.rows, teamId));
        if (row.skill_version_ids.some(id => !visible.has(id))) return null;
      }
      return {
        agentId: row.agent_id, agentVersionId: row.agent_version_id,
        skillVersionIds: row.skill_version_ids as string[],
        modelProvider: row.model_provider, modelId: row.model_id,
        instructions: row.instructions,
        skillScope: agentSkillScopeForStableName(row.stable_name),
      };
    });
  }

  /**
   * #2038 —— 见 `DefaultAgentResolver` 端口文档：三级确定性排序（系统预置「通用助手」
   * stable_name → deep-agent provider → created_at/id 最早），与 `resolvePublished`
   * 同一个 JOIN 形状（enabled + published_at 非空），保证解析出来的 id 回头喂给
   * `resolvePublished` 必然命中——不会推荐一个自己都跑不了的默认。
   */
  resolveDefaultAgentId(orgId: OrgId, viewerUserId?: string): Promise<string | null> {
    return this.db.withTenant(orgId, async (s) => {
      if (viewerUserId) {
        await s.query("SELECT set_config('app.current_user_id', $1, true)", [viewerUserId]);
      }
      const tables = await s.query<{ ready: boolean }>(
        "SELECT to_regclass($1) IS NOT NULL AND to_regclass($2) IS NOT NULL AS ready",
        [`${this.schema}.agents`, `${this.schema}.agent_versions`],
      );
      if (!tables.rows[0]?.ready) return null;
      const result = await s.query<{ agent_id: string }>(
        `SELECT a.id AS agent_id
           FROM "${this.schema}".agents a JOIN "${this.schema}".agent_versions v
             ON ${PUBLISHED_AGENT_VERSION_MATCH}
          WHERE ${PUBLISHED_AGENT_IN_SCOPE} AND ${PUBLISHED_AGENT_ENABLED}
          ORDER BY COALESCE(a.stable_name = $2, false) DESC,
                   COALESCE(v.model_provider = $3, false) DESC,
                   a.created_at ASC, a.id ASC
          LIMIT 1`,
        [orgId, agentDefaults.DEFAULT_AGENT_STABLE_NAME, DEEP_AGENT_PROVIDER_NAME],
      );
      return result.rows[0]?.agent_id ?? null;
    });
  }
}
