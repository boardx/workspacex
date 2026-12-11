import type {Attachment as PublicAttachment} from "@repo/contracts/chat-file-upload";
import type { ArtifactContinuationContext } from "@repo/contracts/artifacts-steering";
import type { OrgId } from "../../domain/org-id";
import type { Guarded } from "../security/permission-filter";
import { AidtContextSelector, aidtContextSelectorJson, AIDT_CONTEXT_LIMITS } from "@repo/contracts/aidt-run-context";
import { computeContentHash } from "../../domain/artifact/content-hash";
import { AidtContextError } from "../aidt-run-context/errors";

export interface PublishedAgentSnapshot {
  /** Server catalog identity only: general is the system default stable name, never a client flag. */
  readonly skillScope?: "agent_pins" | "general";
  readonly agentId: string;
  readonly agentVersionId: string;
  readonly skillVersionIds: readonly string[];
  readonly modelProvider: string;
  readonly modelId: string;
  /**
   * The pinned version's system instructions.
   *
   * Added for `trialRunAgent` (agent-runtime bundle, #595 Line A), which needs the same
   * "one published Agent version, resolved by id" fact this port already answers for the
   * Chat acceptance path -- just with one more column read off the same row. The acceptance
   * path (`pg-chat-message-command-repository.ts`'s `accept`) does not read this field; it
   * only exists here so trial run does not open a second query path to `agent_versions`.
   */
  readonly instructions: string;
}

/** Consumer boundary implemented by the durable Agent catalog from #417. */
export interface PublishedAgentReader {
  resolvePublished(orgId: OrgId, agentId: string, viewerUserId?: string): Promise<PublishedAgentSnapshot | null>;
}

export const PUBLISHED_AGENT_READER = Symbol("PublishedAgentReader");

/**
 * #2038 —— 「这个 org 的标准默认 agent 是谁」的读口。
 *
 * ## 为什么是独立接口，不是 `PublishedAgentReader` 上加一个方法
 *
 * `PublishedAgentReader` 已有七个消费点（message-roundtrip / agui-bridge / trial-run /
 * followup-suggestions / quick-digital-interview …），各自的测试替身只实现
 * `resolvePublished` 一个方法。默认解析目前只有 `copilotkit-agui.controller.ts` 一个
 * 消费者——把方法塞进老接口会迫使所有无关替身跟着改，而它们与「默认 agent」这个
 * 事实毫无关系。真实适配器（`PgPublishedAgentReader`）同时实现两个接口，DI 里
 * `DEFAULT_AGENT_RESOLVER` 用 `useExisting` 指向同一个实例，不开第二条 SQL 旁路。
 *
 * ## 确定性规则（devapp 实测事故 #2038 的机制性修复）
 *
 * 返回该 org 下 enabled 且已发布的 agent 里确定性的一个：
 * ① `stable_name = agentDefaults.DEFAULT_AGENT_STABLE_NAME`（组织 bootstrap 时
 *    `ensureDefaultAgent` 种的「通用助手」——它存在的全部意义就是当默认）优先；
 * ② 否则 `model_provider = 'deep-agent'` 优先（CopilotKit v2 轨道的完整能力
 *    （计划句/工具步骤/HITL）只有 deep-agent provider 全部走通，见
 *    `deepagent-copilotkit-backlog.md`）；
 * ③ 同级按 `created_at ASC, id ASC`——最早建的那个，重复调用永远同一个答案。
 * 一个都没有 → `null`，由调用方给出人类可读错误（不伪造默认）。
 */
export interface DefaultAgentResolver {
  resolveDefaultAgentId(orgId: OrgId): Promise<string | null>;
}

export const DEFAULT_AGENT_RESOLVER = Symbol("DefaultAgentResolver");

/**
 * #1559 —— **会话内临时挂载（F65）在 run 构建路径上的读口。**
 *
 * ## 为什么它在这里，而不是复用 `ThreadMountStorePort`
 *
 * `ThreadMountStorePort`（`application/skill/ports.ts`）的形状是「读出整份列表 →
 * 用例算 → 写回」，服务的是挂载/摘除这两个写用例。run 构建要的是另一个问题的答案：
 * **这条线程此刻生效、且运行时读得到的那些 skill 版本 id**。用前者会把「哪些行
 * 运行时读得到」这个判定散到调用方去（见下条），而那正是 #1559 的形状。
 *
 * ## 返回值只含**模型 A**（`skills` / `skill_versions`）的版本 id
 *
 * `readPinnedSkills`（`pg-agent-run-repository.ts`）只读模型 A。把一条模型 B 的存量
 * 挂载塞进 `agent_runs.skill_version_ids`，`execute-run.ts` 会因为「钉了 N 个、读回
 * M < N 个」以 `SKILL_VERSION_UNAVAILABLE` 让整次 run 失败——把一个存量数据问题
 * 变成一次用户可见故障。判别发生在适配器的那条 SQL 里（JOIN 得上 `skill_versions`
 * + `skills` 就是模型 A），与运行时自己的可达性条件同源，不是第二份规则。
 * 为什么不是一个库级外键 / 判别列：见适配器
 * `pg-thread-mounted-skill-reader.ts` 头注——#1534（已合入）已把那件事裁给应用层。
 *
 * ⚠ 这**不是**静默 fallback：被排除的只有运行时**结构上**读不到的存量模型 B 行
 *   （F190 之后不可能新增），它们在挂载列表里照常显示。模型 A 的挂载不筛
 *   `published`：版本被取消发布时那次 run 应该明确失败，不该被悄悄过滤掉。
 *
 * 顺序：`mounted_at, mount_id` 升序（先挂的在前）——`skillVersionIds` 的顺序是语义
 * 属性（`execute-run.ts` 的 `buildSystemPrompt` 头注），所以它必须是确定的。
 */
export interface ThreadMountedSkillReader {
  /**
   * ⚠ 返回 `Guarded`，与本文件其余读口（`findAccepted` / `page`）同一条纪律：
   *   调用方必须先 `discloseDecided` 才拿得到值。判权其实已经在
   *   `acceptHumanMessage` 的 `authorize()` 里做完了，但「已经判过了」是一句
   *   **约定**——`lint-permission-paths.mjs` 只认结构（仓储 import 了
   *   `permission-filter` 才算走在受判读路径上），而它是对的：一个返回裸数组的
   *   租户读口，下一个调用方就能在没判权的地方用上它。
   *
   * `projectId` 与本文件其余读口一样只是 `Guarded` 的描述性元数据；个人线程
   *   （`projectId === null`）用合成 id，同 `findAccepted` 的先例。
   *   requesterTeamId 来自服务端线程授权的组织成员身份。缺失时只允许 org-wide。
   */
  activeMountedSkillVersionIds(
    orgId: OrgId,
    input: { projectId: string | null; threadId: string; requesterTeamId?: string | null },
  ): Promise<Guarded<readonly string[]>>;
}

export const THREAD_MOUNTED_SKILL_READER = Symbol("ThreadMountedSkillReader");

/**
 * #2514（2026-09-02 人类裁决）—— **agent 默认加载的 skill 全集**在 run 构建路径上的读口。
 *
 * 裁决原话：skills 不由用户在 composer 里挑选——agent 直接加载全部已启用 skill；选了
 * 具体 agent 时，该 agent 自己的 skill 编排覆盖全局列表。前者就是这个读口回答的问题：
 * **这个组织此刻「已启用」、且运行时读得到的 skill，各自当前生效的版本 id 是哪些**。
 *
 * ## 口径与 `listSkills` 同源，不是第二份规则
 *
 * 「已启用」= `pg-skill-contract-repository.ts` `listAll()` wave2 分支的那条 WHERE
 * （`skills.status = 'enabled'`，含平台组织 `org-platform` 的行）；「当前生效版本」=
 * 同一条 SQL 里的子查询（最新一条 `published` 版本）。没有已发布版本的 skill
 * （草稿期 `current_version_id` 为 null）**不在结果里**——它对模型输入本来就没有正文。
 *
 * ## 只含模型 A（`skills` / `skill_versions`）
 *
 * 理由逐字同 `ThreadMountedSkillReader`：`readPinnedSkills` 只读模型 A，塞进一个读不回
 * 正文的版本会让整次 run 以 `SKILL_VERSION_UNAVAILABLE` 失败。
 *
 * 顺序：`created_at ASC, id ASC`——`skillVersionIds` 的顺序是语义属性（`execute-run.ts`
 * 的 `buildSystemPrompt` 头注），必须确定。
 *
 * ⚠ 返回 `Guarded`，与本文件其余读口同一条纪律：调用方必须先 `discloseDecided`。
 */
export interface EnabledSkillVersionReader {
  currentEnabledSkillVersionIds(
    orgId: OrgId,
    input: { projectId: string | null; threadId: string; requesterTeamId?: string | null },
  ): Promise<Guarded<readonly string[]>>;
}

export const ENABLED_SKILL_VERSION_READER = Symbol("EnabledSkillVersionReader");

export interface AcceptedHumanMessage {
  /** Internal immutable request identity; null/absent is an ordinary or historical run. */
  readonly aidtSelectorHash?: string | null;
  /** AIDT replay compares the accepted attachment set, never attaches new material to an old run. */
  readonly attachmentIds?: readonly string[];
  readonly skillScope?: "agent_pins" | "general" | null;
  readonly id: string;
  readonly threadId: string;
  readonly authorId: string;
  readonly text: string;
  readonly clientMessageId: string;
  readonly requestedAgentId: string;
  readonly createdAt: string;
  readonly agentRunId: string;
  readonly runStatus: "queued";
  /**
   * #2693 —— `true` when this call hit `acceptHumanMessage`'s idempotency guard (same
   * `clientMessageId` as an earlier, already-accepted call for this thread/actor) and
   * handed back the ALREADY-RUNNING run instead of creating a new one. `false` for a
   * genuinely fresh accept. Callers that poll a run's progress after this (`agui-bridge.ts`)
   * need this to tell "brand-new run, nothing reported yet" apart from "an in-flight run a
   * RETRIED request just reattached to, which may already have steps/deltas an earlier
   * request already streamed to the client" — see `runAguiBridgeTurn`'s use of this field.
   *
   * Optional (not set by `ChatMessageCommandRepository`'s row mapper — the repository has
   * no notion of "reused", only `acceptHumanMessage` does, which stamps it explicitly on
   * both return paths before handing the value to a caller) so existing repository
   * implementations do not need a matching change.
   */
  readonly reused?: boolean;
}

/**
 * #946 · V9-a F151：消息挂的附件投影（listMessages 回读一份）。形状与契约 `Attachment`
 * 一致（id/filename/mime/bytes/createdAt），是那份的**运行时映射**，不另立第二事实源。
 */
export interface MessageAttachment extends Pick<PublicAttachment,"extractionStatus"|"extractionError"> {
  readonly id: string;
  readonly filename: string;
  readonly mime: string;
  readonly bytes: number;
  readonly createdAt: string;
}

/**
 * #946 · V9-a F151：`accept` 里挂附件时，attachmentIds 有 id 不属本线程 / 已挂过别的消息 /
 * 不存在——由仓储在**同一事务内**抛出，回滚整条消息写入（原子）。用例 catch 后转
 * `MessageAttachmentNotPendingError`，控制器映射 422 `ATTACHMENT_NOT_PENDING`。
 */
export class AttachmentNotPendingError extends Error {
  constructor() {
    super("ATTACHMENT_NOT_PENDING");
    this.name = "AttachmentNotPendingError";
  }
}

export interface MessagePageRow {
  readonly id: string;
  readonly authorKind: "human" | "agent";
  readonly authorId: string;
  readonly agentId: string | null;
  readonly text: string;
  readonly clientMessageId: string | null;
  readonly agentRunId: string | null;
  readonly replyToMessageId: string | null;
  readonly rawTranscript: boolean;
  readonly visibilityScope: string | null;
  readonly createdAt: string;
}

export type AcceptMessageOutcome =
  | { readonly kind: "created" | "replay"; readonly accepted: AcceptedHumanMessage }
  | { readonly kind: "conflict" };

/** Both acceptance guards use the contract's canonical selector, never a client-provided hash. */
export function prepareAidtMessageSelector(raw: AidtContextSelector | undefined):
  { selector: AidtContextSelector; hash: string } | undefined {
  if (raw === undefined) return undefined;
  if (new TextEncoder().encode(JSON.stringify(raw)).length > AIDT_CONTEXT_LIMITS.selectorBytes) {
    throw new AidtContextError("AIDT_CONTEXT_TOO_LARGE");
  }
  const parsed = AidtContextSelector.safeParse(raw);
  if (!parsed.success) throw new AidtContextError("AIDT_CONTEXT_INVALID");
  return { selector: parsed.data, hash: computeContentHash(new TextEncoder().encode(aidtContextSelectorJson(parsed.data))) };
}

/** Keep ordinary Chat identity unchanged; AIDT additionally freezes its material selector and attachments. */
export function sameAcceptedMessagePayload(
  accepted: AcceptedHumanMessage,
  input: { text: string; selectedAgentId: string; aidtSelectorHash?: string | null; attachmentIds?: readonly string[] },
): boolean {
  if (accepted.text !== input.text || accepted.requestedAgentId !== input.selectedAgentId
    || (accepted.aidtSelectorHash ?? null) !== (input.aidtSelectorHash ?? null)) return false;
  if (input.aidtSelectorHash == null) return true;
  const ids = (value: readonly string[] | undefined) => JSON.stringify([...new Set(value ?? [])].sort());
  return ids(accepted.attachmentIds) === ids(input.attachmentIds);
}

/**
 * 🔴 #594：三处 `projectId` 全部改成 `string | null`——`null` = 消息挂在一条
 * 个人线程上。仓储实现只把它当一个可为空的过滤/落库字段用，**不做任何判权**
 * （判权已经在 `message-roundtrip.ts` 调 `resolveVisibility` 那一步做完了，
 * 见 `ports.ts` 文件头「正文只在判定通过后取」）。
 */
export interface ChatMessageCommandRepository {
  findAccepted(
    orgId: OrgId,
    input: { projectId: string | null; threadId: string; actorId: string; clientMessageId: string },
  ): Promise<Guarded<AcceptedHumanMessage | null>>;

  accept(
    orgId: OrgId,
    input: {
      threadId: string;
      projectId: string | null;
      actorId: string;
      clientMessageId: string;
      text: string;
      selectedAgentId: string;
      messageId: string;
      runId: string;
      snapshot: PublishedAgentSnapshot;
      /** Validated selector only; the repository prepares authorized source bytes inside its transaction. */
      aidtContext?: AidtContextSelector;
      /**
       * #946 · V9-a F151：挂到这条消息上的 pending 附件 id（已去重、≤10）。在**同一事务内**
       * set message_id；任一 id 不属本线程/已挂过/不存在 ⇒ 抛 `AttachmentNotPendingError`
       * 回滚整条消息（消息与挂附件是一个原子动作）。空/缺省 = 不挂附件。
       */
      attachmentIds?: readonly string[];
      artifactContinuation?: ArtifactContinuationContext;
      queuedMessageId?: string;
      /**
       * issue #3405 —— 这条消息是「上一轮没来得及采纳的插话被带入下一轮」产生的，
       * 值是那一轮来源 run 的 id。落在 `chat_messages.carried_over_from_run_id` 上，
       * 是**深度上限 ≤ 1** 的唯一判据（见 migration 20260911060000 的触发器）：
       * 带入轮自己再有未应用插话时不再自动带入，自动循环在这里终止。
       */
      carriedOverFromRunId?: string;
    },
  ): Promise<Guarded<AcceptMessageOutcome>>;

  /**
   * #946 · V9-a F151：按消息 id 批量回读附件（listMessages 投影）。返回 messageId → 附件数组
   * （按 createdAt,id 升序）。无附件的消息不在 map 里。
   */
  attachmentsByMessage(
    orgId: OrgId,
    messageIds: readonly string[],
  ): Promise<ReadonlyMap<string, readonly MessageAttachment[]>>;

  page(
    orgId: OrgId,
    input: {
      threadId: string;
      projectId: string | null;
      after: { createdAt: string; messageId: string } | null;
      limit: number;
    },
  ): Promise<Guarded<{ rows: readonly MessagePageRow[]; hasMore: boolean; privacyEpoch?: number; privacyWatermark?: string | null }>>;
}

export const CHAT_MESSAGE_COMMAND_REPOSITORY = Symbol("ChatMessageCommandRepository");

/** Retryable: an earlier message or active run still owns the thread. */
export class QueuedMessageNotReadyError extends Error {}
