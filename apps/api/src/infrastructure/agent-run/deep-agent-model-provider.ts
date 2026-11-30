import { AUDIO_TRANSCRIBE_TOOL, AUDIO_TRANSCRIBE_LIMITS, encodeAudioTranscribedReceiptSummary } from "@repo/contracts/standard-audio-tools";
import { IMAGE_GENERATE_TOOL, IMAGE_GENERATE_LIMITS, encodeImageGeneratedReceiptSummary } from "@repo/contracts/standard-image-tools";
import { verifyReferenceDispatch, revalidateReferenceDispatch, observeReferenceDispatch } from "../../application/agent-run/reference-dispatch";
import {throwPrivateCreditFailure} from "./private-credit-failure";
import { deepAgentToolResultSucceeded } from "./deep-agent-command-outcome";
import { AsyncLocalStorage } from "node:async_hooks";
import { composeAssistantBodies } from "../../application/agent-run/assistant-body-composition";
const subtaskCallSignal = new AsyncLocalStorage<AbortSignal | undefined>();
import { NativeSessionBindingRef, NATIVE_SESSION_CONFIG_KEY } from "@repo/contracts/native-session-binding";
import { toolArgumentsDigest } from "../../application/agent-run/tool-arguments-digest";
import { parseWorkSkillManifest } from "../../domain/skill/work-skill-manifest";
import { SkillActivityStream, type SkillActivityFact } from "@repo/contracts/skill-activity";
import { ToolProgressStream } from "@repo/contracts/execution-journal";
import {
  DEPLOYMENT_EDITION_ENV, SKILL_ACTIVITY_GAP_NOTE, parseDeploymentEdition,
  skillActivityDeliveryDiscipline, type SkillActivityDeliveryDisciplineValue,
} from "@repo/contracts/deployment";
import { assertCurrentRunLease } from "../../application/agent-run/run-lease";
import type { ReconciledRemoteRun } from "../../application/agent-run/run-recovery";
import { publicExecutionPayload } from "../../application/agent-run/public-execution-payload";
import { RestorableInterrupt } from "@repo/contracts/agent-interrupts";
import type { ModelDeltaMetadata } from "../../application/agent-run/ports";
// issue #3346 —— 视觉判据与 image part 编码的单一事实源，与 `ConfiguredModelProvider` 共用。
import { toImagePart, readVisionModelIds, type WireContentPart } from "./model-vision-wire";
/**
 * `DeepAgentModelProvider` -- the `ModelCallPort` for the new deepagents-backed general
 * assistant (#740, replacing the TS tool loop this PR does NOT yet remove -- see #741 for
 * that step). Architecture decided in #738; the remote service itself is #739
 * (`apps/deep-agent-service`).
 *
 * ## Same shape as `DeepResearchModelProvider`, on purpose
 *
 * Both talk to a standalone LangGraph service via `langgraph dev`'s HTTP surface (create
 * thread → create run → poll status → read state) -- see that file's own header for why
 * this is a separate `ModelCallPort` implementation rather than a `ConfiguredModelProvider`
 * variant. This class is deliberately NOT a shared base class with
 * `DeepResearchModelProvider`: the two differ in exactly the two places that matter (what
 * goes into the run's `input`/`config`, and how the final answer is read back), and a
 * shared abstraction over "poll a LangGraph run to a terminal state" for two call sites
 * would be premature -- if a THIRD LangGraph-backed provider shows up, that is the moment
 * to extract one, not before.
 *
 * ## What makes this one different: `config.configurable.org_skills`
 *
 * `open_deep_research` has no notion of "this organization's Skills" -- it is one fixed
 * research graph, same for every org. This service's graph (`apps/deep-agent-service`) DOES
 * need per-run data: the run's pinned Skills, so its `call_skill` tool can execute one for
 * real (see that package's `tools.py` header for why the tool set itself is static and the
 * DATA is what varies per run). `ModelCallInput.skills` (#740, added alongside this file)
 * carries exactly that -- forwarded here verbatim into the run's `config`, LangGraph's own
 * mechanism for per-run data a graph's tools can read via `RunnableConfig`.
 *
 * ## `input.system` is still sent, and still contains full Skill bodies -- not a mistake
 *
 * `execute-run.ts` builds `system` via `buildSystemPrompt`/`buildOrchestratorSystemPrompt`
 * regardless of which provider ends up receiving it -- both already paste every pinned
 * Skill's full content into that string (`buildSystemPrompt`'s own doc comment). Sending it
 * here on top of `org_skills` looks redundant, but it is the SAME choice #725 made when it
 * added tool-calling on top of the pre-existing "paste the whole Skill body in" behaviour:
 * the model gets the content as context immediately AND a real way to invoke it for a
 * focused execution, rather than one replacing the other. `apps/deep-agent-service`'s own
 * `system_prompt` (baked into the graph at construction, see `graph.py`) additionally tells
 * the model to prefer calling a tool over answering from memorized Skill text.
 *
 * ## ⚠ Not verified end-to-end (#739's own limitation carries over here)
 *
 * This file's HTTP client logic IS covered by a real loopback-server test (see
 * `deep-agent-model-provider.test.ts`, same style as
 * `configured-model-provider-stream.test.ts`). What is NOT verified: whether
 * `apps/deep-agent-service`'s actual `langgraph dev` process accepts this exact request
 * shape and whether a `deepagents`-built graph honours an extra system message the way this
 * file assumes (#739 could not install `deepagents` in its sandbox -- Python 3.9 vs. the
 * package's `>=3.11` requirement). First real run against a live service is outstanding.
 *
 * ## #783 -- `completeWithProgress`: reading the SAME poll loop's state mid-flight
 *
 * #742's investigation (issue #742 comment thread) concluded the only way to know whether
 * `apps/deep-agent-service`'s intermediate state is observable is to look at a REAL run's
 * `GET /threads/:id/state` while it is still `running` -- #739's environment could never
 * install `deepagents` to produce one. #781 (LangGraph as the full chat orchestration
 * layer) made that observation possible: the human verified #739's service manually on the
 * VM with real `deepagents==0.7.5` and confirmed a run's `state` DOES already carry a
 * `messages` array shaped like standard LangChain messages, growing as the graph's `task`/
 * `call_skill` tool calls happen (an `AIMessage` with a non-empty `tool_calls` array,
 * followed by a `ToolMessage` carrying that call's `tool_call_id` and result content) --
 * this is the SAME `values.messages` shape `readFinalReply` already reads for the terminal
 * answer, just observed WHILE `running` instead of only once at `success`.
 *
 * `completeWithProgress` therefore does not add a second polling loop: it is `complete()`'s
 * OWN status-poll loop, with one extra read (`GET /threads/:id/state`) per iteration, same
 * discipline `agui-bridge.ts`'s "read deltas, then read status, same iteration" already
 * uses for `DeepResearchModelProvider`-adjacent streaming. `extractToolCallEvents` pairs
 * each `AIMessage.tool_calls[]` entry with the `ToolMessage` that answers it (matched by
 * `tool_call_id`).
 *
 * ## #742 Gap 1（CopilotKit 对标）—— `in_progress` 不再是"猜"，是真事件
 *
 * 这条头注曾经写着"a call announced but not yet answered is not reported early as a
 * guess"——那是在 `AgentRunStepStatus` 只有两个终态值的年代做的取舍：没有第三种状态可以
 * 承载"已宣布、还没结果"，提前报告就只能落成一个撒谎的 `succeeded`。CopilotKit 的 Tool
 * Call Rendering / State Rendering 模式要求至少 `inProgress`/`complete` 两态迁移
 * （#742 Gap 1），账本加了 `in_progress` 状态之后，"announced but not answered" 不再是一个
 * 要猜的结论，是一个可以如实记录的真实阶段——`extractToolCallEvents` 现在为每个
 * `tool_calls[]` 条目在被宣布的那一刻就报一次 `phase: "in_progress"`，结果到达时再报一次
 * `phase: "complete"`，两次事件共享同一个 `toolCallId`。`agent_run_steps` 是 append-only
 * 账本（DB 级强制，见 `AppendedRunStep.toolCallId` 的头注），这两次事件因此落成两行，
 * 由读端按 `toolCallId` 折叠回一张卡片，不是同一行被原地改写。
 */
import { createHash, randomUUID } from "node:crypto";
import { canonicalSkillPackageManifest } from "@repo/contracts/skill-package-manifest";
import { normalizeAgentInterruptArgs } from "../../domain/agent-run/agent-interrupt-args";
import { DEEP_AGENT_HITL_TOOL_NAME, DEEP_AGENT_HITL_ARGS_MAX_CHARS } from "@repo/contracts/deep-agent-hitl";
import {
  AGENT_INTERRUPTS_TOOL_NAME_LIST,
  AGENT_INTERRUPTS_ARGS_MAX_CHARS,
} from "@repo/contracts/agent-interrupts";
import { AguiTodosSnapshot } from "@repo/contracts/agui-state-events";
import type { kernelGateway as KG } from "@repo/contracts";
import { standardCapabilities as SC } from "@repo/contracts";
import { KERNEL_INTERJECTION_CONFIGURABLE_KEY } from "@repo/contracts/artifacts-steering";
import { KERNEL_HITL_SKILLS_CONFIGURABLE_KEY } from "@repo/contracts/plan-permissions";
import { PLAN_CONFIRM_MIN_STEPS_CONFIGURABLE_KEY } from "@repo/contracts/plan-control";

import type {
  ModelCallCompletion,
  ModelCallInput,
  ModelCallProgressEvent,
  PinnedSkillContent,
} from "../../application/agent-run/ports";
import {
  DEEP_AGENT_PROVIDER_NAME,
  ModelCallError,
  ModelCallInterruptedError,
  type ModelCallPort,
} from "../../application/agent-run/ports";

/**
 * Re-exported, not declared here anymore -- design-delta `skill-lazy-loading` moved the
 * one declaration to `application/agent-run/ports.ts` so `execute-run.ts` (an
 * `application`-layer file, may not import `infrastructure`) can reach it too. See that
 * constant's own doc comment for the full reasoning. Existing importers of this module
 * keep working unchanged.
 */
export { DEEP_AGENT_PROVIDER_NAME };
/** Must match `langgraph.json`'s `graphs` key in `apps/deep-agent-service` verbatim. */
const ASSISTANT_ID = "Deep Agent";

export interface DeepAgentProviderConfig {
  /**
   * DA-03（#1749，rubric D3）：`KERNEL_DEEP_AGENT_STREAM_ENABLED === "1"` 时，
   * `completeWithProgress` 优先走 LangGraph 的 `POST /threads/:id/runs/stream` SSE
   * 取 token 级增量；关闭或流路失败时回退到下方的状态轮询——回退路径与开关不存在时
   * **逐字相同**（S1=B 双轨纪律：新通路故障不得比旧世界更糟）。
   * 默认关。与 `KERNEL_MODEL_STREAM_ENABLED` 同一个灰度模式（configured-model-provider 先例）。
   */
  readonly streamEnabled?: boolean;
  /**
   * Only an internal address, same discipline as `DeepResearchProviderConfig.baseUrl` --
   * this service has no auth of its own. UNLIKE that sibling config, this has no "known
   * real deployment" default: #739's service has never been deployed anywhere yet (per the
   * human's own instruction, standing it up on the VM is a manual step for later, not part
   * of this PR). Defaulting to a guessed port would be a fabricated-looking value for a
   * deployment that does not exist -- empty string (see `complete()`'s guard below) is the
   * honest default until whoever deploys it sets `KERNEL_DEEP_AGENT_BASE_URL` for real.
   */
  readonly baseUrl: string;
  readonly pollIntervalMs: number;
  readonly timeoutMs: number;
  /**
   * issue #2664 -- 这个 API 进程自身、从 `apps/deep-agent-service` 容器可达的地址。
   * `spawn_async_task` 工具用它拼出 `POST <subtaskCallbackBaseUrl>/internal/subtask-runs`
   * 把子任务信息写回来。空字符串（默认，同 `baseUrl` 自己的"没有已知真实部署"纪律）
   * ⇒ `configurable.subtask_callback_base_url` 这个键根本不出现，Python 侧
   * `spawn_async_task` 按其自身文档降级为"收到但无法派发"的诚实结果，不静默假装成功。
   */
  readonly subtaskCallbackBaseUrl?: string;
  /**
   * 与 `subtask-run.controller.ts` 读取的**同一个**环境变量值（`x-deep-agent-internal-key`
   * 请求头）——单一事实源是 `DEEP_AGENT_SERVICE_INTERNAL_KEY` 这个环境变量本身，两侧
   * 各自读一次，不在代码里互相复制字面量。空字符串 ⇒ 同上，键不出现。
   *
   * ⚠ 两个字段都是**可选**（不是 `readDeepAgentProviderConfig` 返回值里其余字段的形状）：
   * 这个接口在本次改动之前已经被多个既有测试直接手写字面量构造过
   * （`deep-agent-stream.test.ts` 等），补两个必填字段会让那些测试的字面量突然不完整而
   * 编译失败——它们与 issue #2664 无关，不该被这次改动波及。缺省按空字符串处理
   * （`this.config.subtaskCallbackBaseUrl ?? ""`），与"没配置"的行为逐字相同。
   */
  readonly subtaskCallbackKey?: string;
  /**
   * issue #3346 —— **内核实际绑定的那个模型的 id**（`KERNEL_DEEP_AGENT_MODEL_ID`，
   * `deep_agent_service/model.py` 读的同一个变量，不是第二份声明）。
   *
   * 为什么不能用 `ModelCallInput.modelId` 判视觉能力：走这条 provider 的 run，
   * `modelId` 恒是路由标签 `"deep-agent"`，不是真正会被调用的模型。视觉是**模型**的
   * 属性——拿路由标签去查 `visionModelIds` 只会永远查不到，或者更糟：查到了却把图发给
   * 一个纯文本模型，它把 image part 静默忽略、照常回一段话，正是 #1558/#3346 那种
   * 「用户以为模型看过了」的形态。
   */
  readonly kernelModelId?: string;
  /**
   * issue #3346 —— 允许收多模态请求体的 modelId 集合。单一事实源是
   * `model-vision-wire.ts` 的 `readVisionModelIds`（`KERNEL_MODEL_VISION_IDS`），与
   * `ConfiguredModelProvider` 读的**是同一份**，这里不解析第二次。
   */
  readonly visionModelIds?: ReadonlySet<string>;
  /**
   * 2026-09-22 —— 技能溯源事实投递不成功时的**故障纪律**。唯一事实源是契约的
   * `skillActivityDeliveryDiscipline(edition)`（`@repo/contracts/deployment`），这里只是
   * 把它读进 provider。缺席 ⇒ `fail-closed`，与本次改动之前**逐字节相同**。
   *
   * ⚠ 放宽的是「投递不成功要不要把整条 run 判失败」，**不是**「缺页要不要记下来」：
   * `best-effort` 下每一次缺页都写一条 `skill_activity_gap` 进账本（`onSkillActivityGap`），
   * 静默降级在本仓是禁止的。
   */
  readonly skillActivityDelivery?: SkillActivityDeliveryDisciplineValue;
}

export function readDeepAgentProviderConfig(
  env: NodeJS.ProcessEnv = process.env,
): DeepAgentProviderConfig {
  // A general-assistant turn should feel closer to interactive chat than deep research's
  // multi-minute report generation, but a deep agent run may still involve several
  // sequential `call_skill` tool calls (each a real, separate model call inside
  // apps/deep-agent-service) -- 5 minutes is a starting placeholder, not a measured figure
  // (no live deployment to measure against yet, see this config's own `baseUrl` comment).
  const timeout = Number(env.KERNEL_DEEP_AGENT_TIMEOUT_MS ?? "300000");
  const pollInterval = Number(env.KERNEL_DEEP_AGENT_POLL_INTERVAL_MS ?? "2000");
  return {
    baseUrl: (env.KERNEL_DEEP_AGENT_BASE_URL ?? "").trim().replace(/\/+$/, ""),
    timeoutMs: Number.isFinite(timeout) && timeout > 0 ? timeout : 300_000,
    pollIntervalMs: Number.isFinite(pollInterval) && pollInterval > 0 ? pollInterval : 2_000,
    streamEnabled: env.KERNEL_DEEP_AGENT_STREAM_ENABLED === "1",
    subtaskCallbackBaseUrl: (env.KERNEL_SUBTASK_CALLBACK_BASE_URL ?? "").trim().replace(/\/+$/, ""),
    subtaskCallbackKey: (env.DEEP_AGENT_SERVICE_INTERNAL_KEY ?? "").trim(),
    // issue #3346 —— 见 `kernelModelId` / `visionModelIds` 各自的文档。内核模型 id 缺席时
    // `supportsVision` 恒 false，行为与本次改动之前逐字节相同（诚实降级，不是赌）。
    kernelModelId: (env.KERNEL_DEEP_AGENT_MODEL_ID ?? "").trim(),
    visionModelIds: readVisionModelIds(env),
    skillActivityDelivery: skillActivityDeliveryDiscipline(parseDeploymentEdition(env[DEPLOYMENT_EDITION_ENV])),
  };
}

/** One LangChain `tool_calls[]` entry on an `AIMessage` -- `args` is whatever JSON object
 * shape the model's tool call carried (`call_skill`'s `{skill_stable_name, task}`,
 * `list_org_skills`'s `{}`), read here as `unknown` and `JSON.stringify`d for the summary,
 * never parsed for meaning -- this file does not need to understand a tool's arguments,
 * only report them. */
interface WireToolCallRequest {
  readonly id?: unknown;
  readonly name?: unknown;
  readonly args?: unknown;
}

/**
 * 2026-09-22 —— **技能溯源**投递失败，与 `ProgressDeliveryError`（工具事件/delta 投递失败）
 * 分开一个类型，因为两者的故障纪律不同：工具事件是持久观察者，任何版次都 fail closed；
 * 溯源事实在本地版可以降级成「记一条缺页、继续跑」。合成一个类型就没法只放宽其中一条。
 */
class SkillActivityDeliveryError extends Error {
  constructor(readonly original: unknown) { super("skill activity delivery failed"); }
}

/** Delivery failure is not a transport reconnect: the durable observer must fail closed. */
class ProgressDeliveryError extends Error {
  constructor(readonly original: unknown) { super("execution event delivery failed"); }
}

interface ThreadMessage {
  readonly artifact?: unknown;
  readonly id?: string;
  readonly status?: unknown;
  readonly type?: string;
  readonly content?: unknown;
  /** Present on an `AIMessage` that asked to call one or more tools (#783). */
  readonly tool_calls?: readonly WireToolCallRequest[];
  /** Present on a `ToolMessage` -- pairs it back to the `AIMessage.tool_calls[]` entry it
   * answers (#783). */
  readonly tool_call_id?: unknown;
}

interface RunStatusResponse {
  readonly status?: string;
}

/** One entry of the deepagents `TodoListMiddleware`'s `state.todos` -- real shape confirmed
 * against a live run's `GET /threads/:id/state` capture (`.harness/state/deepagent-eval/
 * 2026-08-23-3d327c13/sse-and-thread-state-evidence-v2/02-thread-state.json`, `.values.todos`).
 * Read as `unknown` here, same discipline `ThreadMessage`'s own fields use -- validated for
 * real by `AguiTodosSnapshot` (imported above) before anything downstream trusts it. */
interface ThreadStateTodo {
  readonly content?: unknown;
  readonly status?: unknown;
}

/** One value of the deepagents `FilesystemMiddleware`'s `state.files` dict (keyed by an
 * in-sandbox path, e.g. `/large_tool_results/<call_id>`) -- shape is `deepagents==0.7.6`'s
 * own `FileData` (`deepagents/backends/protocol.py`, verified by extracting the published
 * wheel: `content`/`encoding` required, `created_at`/`modified_at` optional). NOT the same
 * namespace as this deployment's own VFS (`apps/api/src/domain/vfs/vfs-uri.ts`'s
 * `vfs://<attachment|artifact>/<id>`) -- see that file's own header and this provider's
 * DA-16 investigation notes for why the two are not interchangeable. Declared here for
 * type-level correctness of what `readState` reads back for verified script admission. */
interface ThreadStateFileData {
  readonly content?: unknown;
  readonly encoding?: unknown;
  readonly created_at?: unknown;
  readonly modified_at?: unknown;
}

interface ThreadStateResponse {
  readonly values?: {
    readonly messages?: readonly ThreadMessage[];
    readonly todos?: readonly ThreadStateTodo[];
    readonly files?: { readonly [path: string]: ThreadStateFileData };
  };
}

/**
 * DA-16 -- the write_todos tool-call event's `toolArgsSummary` used to be a re-serialization
 * of the model's own `tool_calls[].args` (what the model ASKED to set). This reads the
 * REAL post-write state instead (`state.values.todos`, populated by deepagents'
 * `TodoListMiddleware` from that same call) -- ground truth, not a reconstruction of the
 * request that produced it. In the happy path the two are byte-for-byte the same JSON
 * (`TodoListMiddleware` applies the call's args verbatim), so this is not a behaviour
 * change for `parseWriteTodosSnapshot`'s consumers; it stops being true only if something
 * OTHER than the write_todos call itself could still be reflected in args but not state
 * (there is no such path in deepagents 0.7.6), or if the args were truncated/malformed
 * before reaching state (the real state read is immune to that by construction).
 *
 * Returns `null` -- not a guess, not the args fallback -- when `values.todos` is absent or
 * fails `AguiTodosSnapshot` validation (same "parse failure ⇒ no event" discipline
 * `parseWriteTodosSnapshot` itself documents). Caller decides whether to keep the
 * args-derived summary in that case (see `emitNewToolEvents`).
 */
function realTodosSummary(todos: readonly ThreadStateTodo[] | undefined): string | null {
  if (todos === undefined) return null;
  const result = AguiTodosSnapshot.safeParse({ todos });
  return result.success ? JSON.stringify(result.data) : null;
}

const PROGRESS_SUMMARY_MAX_CHARS = 500;

/** Same truncation discipline `execute-run.ts`'s retired TS tool loop used for
 * `AppendedRunStep.toolArgsSummary`/`toolResultSummary` (#725's `summarize`, see that
 * function's own doc comment before #741 removed it) -- these are for on-run VISIBILITY,
 * never a digest, so a long value is truncated rather than hashed or dropped. */
function summarizeProgressText(text: string, maxChars = PROGRESS_SUMMARY_MAX_CHARS): string {
  const trimmed = text.trim();
  return trimmed.length > maxChars ? `${trimmed.slice(0, maxChars)}…` : trimmed;
}

/**
 * #742 Gap 1 -- two running sets, one per phase, so a call gets reported exactly once
 * per phase it actually passes through: `inProgress` = ids that already got an
 * `in_progress` event, `complete` = ids that already got their terminal event. Kept
 * separate (not one "seen" set) because a call legitimately fires BOTH events over its
 * lifetime -- collapsing them would either re-announce a completed call as in-progress or,
 * worse, skip the terminal event because the id "was already emitted".
 */
export interface ToolCallEmittedIds {
  readonly inProgress: Set<string>;
  readonly complete: Set<string>;
}

/**
 * Walk `messages` (the FULL array, fresh every call -- see this file's own header on why
 * that is simpler and safe here) and report:
 *  - an `in_progress` `ModelCallProgressEvent` the FIRST time an `AIMessage.tool_calls[]`
 *    entry is seen that has not already gotten one (#742 Gap 1 -- previously a call
 *    announced but not yet answered was not reported at all: "not reported early as a
 *    guess". It now IS reported, exactly once, as `in_progress`, precisely because a
 *    client watching a run in progress is the whole point of that phase existing.)
 *  - a `"complete"` `ModelCallProgressEvent` once both the `AIMessage.tool_calls[]` entry
 *    AND the `ToolMessage` that answers it (paired by `tool_call_id`) are present, same as
 *    before this feature.
 *
 * Both event kinds carry `toolCallId` so `execute-run.ts` can correlate the pair into one
 * ledger group without them ever needing to be the SAME database row (`agent_run_steps` is
 * append-only -- see `AppendedRunStep.toolCallId`'s own doc).
 *
 * `emittedIds` is the caller's running record of what has already gone out on earlier
 * polls; this function neither reads nor mutates it beyond skipping ids already in the
 * relevant set -- the caller owns when an id is added, so a rejected `onProgress` (see
 * `ModelCallPort.completeWithProgress`'s own doc: "not best effort") does not leave an id
 * marked emitted for an event that never actually made it out.
 */
function extractToolCallEvents(
  messages: readonly ThreadMessage[],
  emittedIds: ToolCallEmittedIds,
): readonly { readonly id: string; readonly phase: "in_progress" | "complete"; readonly event: ModelCallProgressEvent }[] {
  const pending = new Map<string, {
    readonly name: string; readonly argsSummary: string | null; readonly planningNote: string | null;
    /** Phase 14 F03 -- the real, untruncated args object, carried through to the "complete"
     * event so `ToolCallStartEvent.args`/the WS bus can have full fidelity (`ports.ts`'s own
     * doc on `ModelCallProgressEvent.toolArgsFull`). */
    readonly argsFull: unknown;
  }>();
  const found: { readonly id: string; readonly phase: "in_progress" | "complete"; readonly event: ModelCallProgressEvent }[] = [];

  for (const message of messages) {
    if (message.type === "ai" && Array.isArray(message.tool_calls) && message.tool_calls.length > 0) {
      const planningNote = typeof message.content === "string" && message.content.trim() !== ""
        ? summarizeProgressText(message.content)
        : null;
      for (const call of message.tool_calls) {
        const id = typeof call.id === "string" ? call.id : null;
        const name = typeof call.name === "string" ? call.name : null;
        if (id === null || name === null) continue;
        // DA-06（#1749，rubric D1）：write_todos 的参数是**结构化数据**，前端规划条
        // 要 JSON.parse 它渲染 todo 列表——500 字符截断会把它切成非法 JSON，规划条
        // 直接瞎掉。todos 由 TodoListMiddleware 生成、条目数有实际上限，4000 字符
        // 足够容纳而不至于失控（DB 列是 text，无长度约束）。其他工具保持 500 截断
        // 纪律不变——它们的 argsSummary 是给人读的摘要，不是给程序解析的数据。
        // issue #2017：待批工具（HITL）的 args 与 write_todos 同理——**要被前端
        // `JSON.parse`**，不是给人读的摘要。审批卡要显示真实参数、edit 决策要把参数
        // 改了再提交，两件事都要求这个 delta 是合法 JSON；而 500 字符截断会在尾部接一个
        // `…` 把它切成非法 JSON。`call_skill` 的 `task` 是自由文本、天然会超 500 字符
        // （其 docstring 明确要求"写清全部上下文"），所以短任务 e2e 会绿、真实长任务会坏。
        // 上限取自契约，与工具名同一个事实源。
        // F212（agent-interrupts 契约内核）：三个新 HITL 虚拟工具（confirm_task_intent/
        // fill_run_params/choose_execution_option）与 call_skill 同一个坑——
        // fill_params 多字段+依据文案、choose_option 2-3 张选项卡三项对照，都大概率
        // 超过 500 字符默认截断。豁免清单是封闭清单，不能整类放行，逐一加名字
        // （`domain.md` 缺口 AI-3，`agent-interrupts.ts` 文件头同一纪律）。
        const maxChars =
          name === "write_todos" ||
          name === DEEP_AGENT_HITL_TOOL_NAME ||
          AGENT_INTERRUPTS_TOOL_NAME_LIST.includes(name)
            ? Math.max(4000, DEEP_AGENT_HITL_ARGS_MAX_CHARS, AGENT_INTERRUPTS_ARGS_MAX_CHARS)
            : undefined;
        // issue #2842：三个具名 HITL 虚拟工具的 args 先归一化（模型把数组字段多编码成
        // JSON 字符串时解回来），summary 与 argsFull 用同一份，前端拿到的就是契约形状。
        const normalizedArgs = normalizeAgentInterruptArgs(name, call.args);
        const argsSummary = normalizedArgs === undefined
          ? null
          : summarizeProgressText(JSON.stringify(normalizedArgs), maxChars);
        pending.set(id, { name, argsSummary, planningNote, argsFull: normalizedArgs });
        // #742 Gap 1: report "announced, not yet answered" exactly once per id.
        if (!emittedIds.inProgress.has(id)) {
          found.push({
            id,
            phase: "in_progress",
            event: {
              toolName: name, toolArgsSummary: argsSummary, toolResultSummary: null,
              planningNote, phase: "in_progress", toolCallId: id, toolArgsFull: call.args,
            },
          });
        }
      }
      continue;
    }
    if (message.type === "tool" && typeof message.tool_call_id === "string") {
      const id = message.tool_call_id;
      const call = pending.get(id);
      if (call === undefined || emittedIds.complete.has(id)) continue;
      const succeeded = deepAgentToolResultSucceeded(call.name, message);
      let audioReceipt: string | null = null;
      if (call.name === AUDIO_TRANSCRIBE_TOOL && succeeded && typeof message.content === "string" && message.content.length <= AUDIO_TRANSCRIBE_LIMITS.responseBytes) {
        try { audioReceipt = encodeAudioTranscribedReceiptSummary(JSON.parse(message.content)); } catch { /* An incomplete tool result never supplies proof. */ }
      }
      let resultSummary = audioReceipt ?? (typeof message.content === "string" && message.content.trim() !== ""
        ? summarizeProgressText(message.content)
        : null);
      if (call.name === IMAGE_GENERATE_TOOL && succeeded) {
        resultSummary = null;
        if (typeof message.content === "string" && message.content.length <= IMAGE_GENERATE_LIMITS.responseBytes) {
          try { resultSummary = encodeImageGeneratedReceiptSummary(JSON.parse(message.content)); } catch { /* An incomplete tool result never supplies proof. */ }
        }
      }
      found.push({
        id,
        phase: "complete",
        event: {
          toolName: call.name, toolArgsSummary: call.argsSummary,
          toolResultSummary: resultSummary, planningNote: call.planningNote,
          phase: "complete", toolCallId: id,
          toolArgsFull: call.argsFull, toolResultFull: message.content, ok: succeeded,
        },
      });
      pending.delete(id);
    }
  }
  return found;
}

/**
 * #1747 —— 从线程状态里把**工具结果正文**收出来，作为脚本解析的候选来源。
 *
 * 为什么最终回复不够：deep-agent 的最后一条 `AIMessage` 是编排模型对工具结果的**转述**。
 * 子模型（`call_skill` 里那次独立调用）按 `scriptProtocol` 写出来的 ```run_script 块留在
 * 它答复的那条 `ToolMessage` 里，永远不会逐字出现在最终回复中。判据只看最终回复时，
 * 挂了 skill 的 deep-agent run 会一路 succeeded 却一个文件都产不出来——#1747 的实测形态。
 *
 * **倒序**返回：最后一次工具调用是真正在回答用户这一问的那次，先看它。
 *
 * 不按工具名过滤（不只挑 `call_skill`）是有意的：这一侧不需要理解某个工具的语义，
 * 判「这段文本里有没有可执行块」的唯一规则在 `run-script-with-retries.ts` 的那条正则，
 * 在这里再加一层按名字的过滤，等于把同一个判断分散到两处。`list_org_skills` 的输出是
 * 一行行技能名，本来就不含代码围栏，过不了那条正则。
 */
function collectScriptCandidates(messages: readonly ThreadMessage[]): readonly string[] {
  const candidates: string[] = [];
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i];
    if (message?.type === "tool" && typeof message.content === "string" && message.content.trim() !== "") {
      candidates.push(message.content);
    }
  }
  return candidates;
}


// The legacy sandbox request budget reserves 1 MiB beyond input files.
const MAX_OFFLOADED_SCRIPT_CANDIDATE_BYTES = 1024 * 1024;

function pinnedToolCandidateText(
  preview: string, callId: string, files: Readonly<Record<string, ThreadStateFileData>> | undefined,
): string | undefined {
  // Match the pinned FilesystemMiddleware's tool offload naming and header.
  // The known call identity determines the only permissible state slot.
  const path = `/large_tool_results/${callId.replace(/[./\\]/g, "_")}`;
  const header = `Tool result too large, the result of this tool call ${callId} was saved in the filesystem at this path: ${path}\n`;
  if (!preview.startsWith(header)) return preview;
  const stored = files && Object.hasOwn(files, path) ? files[path] : undefined;
  const data = stored?.content;
  if (stored?.encoding !== "utf-8" || typeof data !== "string" || !data ||
      data.length > MAX_OFFLOADED_SCRIPT_CANDIDATE_BYTES || Buffer.byteLength(data, "utf8") > MAX_OFFLOADED_SCRIPT_CANDIDATE_BYTES) return undefined;
  return data;
}

/** Scripts from a package-backed tool result must have been returned by a
 * completed call in this turn and carry the exact installed package receipt.
 */
function collectPinnedTurnScriptCandidates(
  messages: readonly ThreadMessage[], turnId: string, skills: readonly PinnedSkillContent[],
  files?: Readonly<Record<string, ThreadStateFileData>>,
): NonNullable<ModelCallCompletion["pinnedScriptCandidates"]> {
  const calls = new Map<string, { count: number; position: number; name: unknown }>();
  const counts = new Map<string, number>();
  const admitted: Array<NonNullable<ModelCallCompletion["pinnedScriptCandidates"]>[number]> = [];
  for (const [position, message] of messages.entries()) {
    if (message.type === "ai" && Array.isArray(message.tool_calls)) {
      for (const call of message.tool_calls) {
        if (typeof call.id !== "string") continue;
        calls.set(call.id, { count: (calls.get(call.id)?.count ?? 0) + 1, position, name: call.name });
      }
    } else if (message.type === "tool" && typeof message.tool_call_id === "string") {
      const id = message.tool_call_id;
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
  }
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i]!;
    const id = message.tool_call_id;
    if (message.type !== "tool" || typeof id !== "string" || message.status !== "success" ||
        counts.get(id) !== 1 || typeof message.content !== "string" || !message.content.trim()) continue;
    const call = calls.get(id);
    if (call?.count !== 1 || call.position >= i || call.name !== "call_skill") continue;
    const receipt = (message.artifact as { wsx_skill_output?: unknown } | null)?.wsx_skill_output;
    if (!receipt || typeof receipt !== "object" || Array.isArray(receipt)) continue;
    const proof = receipt as Record<string, unknown>;
    const matching = skills.filter(skill => skill.stableName === proof.skill);
    const [skill] = matching;
    if (matching.length !== 1 || !skill?.package || skill.package.versionId !== skill.versionId ||
        proof.turn_id !== turnId || proof.tool_call_id !== id || proof.version_id !== skill.versionId ||
        proof.content_sha256 !== createHash("sha256").update(skill.content).digest("hex")) continue;
    const candidate = pinnedToolCandidateText(message.content, id, files);
    if (candidate === undefined || proof.output_sha256 !== createHash("sha256").update(candidate).digest("hex")) continue;
    try {
      const manifest = canonicalSkillPackageManifest(skill.package.files);
      const packageSha256 = createHash("sha256").update(manifest).digest("hex");
      if (proof.package_sha256 !== packageSha256) continue;
      admitted.push({ text: candidate, versionId: skill.versionId, stableName: skill.stableName, sourceToolCallId: id, packageSha256 });
    } catch {
      continue;
    }
  }
  return admitted;
}

/** Wire shape for `config.configurable.org_skills` -- matches
 * `apps/deep-agent-service/src/deep_agent_service/tools.py`'s `OrgSkill` TypedDict field
 * names verbatim (snake_case, because that side reads it as plain JSON, not through this
 * type). Keep the two in sync by hand; there is no shared schema across the language
 * boundary yet -- a follow-up worth having once this path is verified end-to-end. */
interface WireHandoffPackage {
  readonly version_id: string;
  readonly skill_id: string;
  readonly package_sha256: string;
}
type WireHandoffInputContract =
  | { readonly status: "unavailable" }
  | (WireHandoffPackage & { readonly status: "undeclared" })
  | (WireHandoffPackage & { readonly status: "declared"; readonly markdown_sha256: string; readonly schema_json: string; readonly schema_sha256: string });

function wireHandoffInputContract(skill: PinnedSkillContent): WireHandoffInputContract | undefined {
  const bounded = Buffer.byteLength(skill.content, "utf8") <= 64 * 1024;
  if (!bounded) return { status: "unavailable" };
  const parsed = parseWorkSkillManifest("SKILL.md", skill.content);
  if (!skill.package) return parsed.kind === "absent" ? undefined : { status: "unavailable" };
  const markdown = skill.package.files.find(file => file.path === "SKILL.md");
  const mdBytes = Buffer.from(skill.content, "utf8");
  const mdHash = createHash("sha256").update(mdBytes).digest("hex");
  if (parsed.kind === "invalid" || skill.package.versionId !== skill.versionId || !markdown ||
      markdown.contentBase64 !== mdBytes.toString("base64") || markdown.digest !== mdHash) {
    return { status: "unavailable" };
  }
  let packageDigest: string;
  try {
    packageDigest = createHash("sha256").update(canonicalSkillPackageManifest(skill.package.files)).digest("hex");
  } catch {
    return { status: "unavailable" };
  }
  const mountedPackage = { version_id: skill.versionId, skill_id: skill.package.skillId, package_sha256: packageDigest };
  if (parsed.kind === "absent") return { status: "undeclared", ...mountedPackage };
  const schema = JSON.stringify(parsed.manifest.inputSchema);
  if (Buffer.byteLength(schema, "utf8") > 16 * 1024) return { status: "unavailable" };
  return { status: "declared", ...mountedPackage, markdown_sha256: mdHash, schema_json: schema,
    schema_sha256: createHash("sha256").update(schema).digest("hex") };
}

interface WireOrgSkill {
  readonly version_id: string;
  readonly handoff_input_contract?: WireHandoffInputContract;
  readonly package?: PinnedSkillContent["package"];
  readonly stable_name: string;
  readonly name: string;
  readonly content: string;
}

function toWireSkills(skills: readonly PinnedSkillContent[] | undefined): readonly WireOrgSkill[] {
  return (skills ?? []).map(s => {
    const inputContract = wireHandoffInputContract(s);
    return {
      stable_name: s.stableName, name: s.name, content: s.content, version_id: s.versionId,
      ...(s.package ? { package: s.package } : {}),
      ...(inputContract ? { handoff_input_contract: inputContract } : {}),
    };
  });
}

/** messages-tuple 里算"模型输出"的 chunk 类型；见 `tryStreamRun` 内对应注释。 */
function isAiMessageChunkType(type: unknown): boolean {
  return type === "AIMessageChunk" || type === "ai";
}

export class DeepAgentModelProvider implements ModelCallPort {
  constructor(private readonly config: DeepAgentProviderConfig) {}

  /** 缺席 ⇒ fail-closed（本次改动之前的行为）。 */
  private get skillActivityBestEffort(): boolean {
    return this.config.skillActivityDelivery === "best-effort";
  }

  /** 记一条缺页。写不进去也不能把一条正在被救回来的 run 再翻成失败——那正好是本次要治的病。 */
  private async noteSkillActivityGap(write?: (note: string) => Promise<void>): Promise<void> {
    try { await write?.(SKILL_ACTIVITY_GAP_NOTE); } catch { /* best-effort by construction */ }
  }

  private memoryConfig(input: ModelCallInput): Record<string, unknown> {
    if (input.executionMode === "text-only" || input.trustedMemoryScope === undefined) return {};
    const scope = SC.TrustedMemoryScope.parse(input.trustedMemoryScope);
    if (!input.orgId || scope.orgId !== input.orgId) throw new Error("memory_scope_tenant_mismatch");
    return { [SC.MEMORY_SCOPE_CONFIG_KEY]: scope };
  }

  private subtaskConfig(input: ModelCallInput): Record<string, string> {
    if (!this.config.subtaskCallbackBaseUrl || input.executionMode === "text-only") return {};
    return {
      subtask_callback_base_url: this.config.subtaskCallbackBaseUrl,
      subtask_callback_key: this.config.subtaskCallbackKey ?? "",
      ...(input.orgId === undefined ? {} : { org_id: input.orgId }),
      ...(input.runId === undefined ? {} : { parent_run_id: input.runId }),
    };
  }

  /** Recovery never calls startRun/createRun. Only an explicitly run-associated
   * checkpoint may supply completion; a thread's newer state is not this run's result. */
  async reconcileExistingRun(chatThreadId:string,remoteRunId:string,logicalRunId?:string,remoteThreadId?:string,runtimeProfile:"legacy"|"native-v1"="legacy"):Promise<ReconciledRemoteRun>{
    const baseUrl=this.config.baseUrl,threadId=remoteThreadId??deriveRemoteThreadId(chatThreadId);
    const signal=AbortSignal.timeout(Math.min(this.config.timeoutMs,15000));
    try{
      const response=await fetch(`${baseUrl}/threads/${threadId}/runs/${encodeURIComponent(remoteRunId)}`,{signal});
      if(!response.ok)return {kind:"uncertain",diagnostic:`remote_run_http_${response.status}`};
      const run=await response.json() as {run_id?:string;status?:string;thread_id?:string};
      if(run.run_id&&run.run_id!==remoteRunId||run.thread_id&&run.thread_id!==threadId)return {kind:"uncertain",diagnostic:"remote_run_identity_mismatch"};
      if(run.status==="pending"||run.status==="running")return {kind:"running"};
      if(run.status==="error"||run.status==="timeout")return {kind:"failed",diagnostic:`remote_${run.status}`};
      if(run.status!=="success"&&run.status!=="interrupted")return {kind:"uncertain",diagnostic:"remote_status_unknown"};
      const stateResponse=await fetch(`${baseUrl}/threads/${threadId}/state`,{signal});
      if(!stateResponse.ok)return {kind:"uncertain",diagnostic:"checkpoint_unavailable"};
      const state=await stateResponse.json() as ThreadStateResponse & {metadata?:{run_id?:string;langgraph_run_id?:string}};
      if(state.metadata?.run_id!==remoteRunId&&state.metadata?.langgraph_run_id!==remoteRunId)return {kind:"uncertain",diagnostic:"checkpoint_run_identity_unverified"};
      // A dynamic interrupt is not equivalent to successful completion. The normal
      // explicit user-resume path remains authoritative until checkpoint decoding is verified.
      const hasControl=(value:unknown,kind:string):boolean=>!!value&&typeof value==="object"&&((value as {kind?:unknown}).kind===kind||Object.values(value).some(item=>hasControl(item,kind)));
      const checkpoint=state as {tasks?:{interrupts?:unknown}[];interrupts?:unknown};
      const interrupts=[checkpoint.interrupts,...(checkpoint.tasks??[]).map(task=>task.interrupts)];
      if(hasControl(interrupts,"user_cancel"))return {kind:"cancelled"};
      if(hasControl(interrupts,"user_pause"))return {kind:"paused"};
      const pending=this.pendingApprovalFromState(state);
      if(run.status==="interrupted"||(state as {next?:unknown[]}).next?.length){
        return pending.toolName!=="unknown"?{kind:"approval",...pending}:{kind:"uncertain",diagnostic:"interrupted_checkpoint_requires_review"};
      }
      if(pending.toolName!=="unknown")return {kind:"uncertain",diagnostic:"checkpoint_has_unfinished_tool"};
      const allMessages=state.values?.messages??[];
      const boundary=logicalRunId?allMessages.findIndex(message=>message.id===turnMessageId(logicalRunId,"user")):-1;
      if(logicalRunId&&boundary<0)return {kind:"uncertain",diagnostic:"checkpoint_turn_boundary_unverified"};
      const messages=boundary<0?allMessages:allMessages.slice(boundary+1);
      // #3243 —— 与 `readCompletion` 同一个正文构造：这里已经切到本轮，`joinTurnAssistantBodies`
      // 直接对切好的消息取全部助手正文（再传 turnKey 会重复找一次锚点）。
      const text=boundary<0?readFinalReply(messages):joinTurnAssistantBodies(messages);
      if(!text.trim())return {kind:"uncertain",diagnostic:"checkpoint_has_no_final_reply"};
      const scriptCandidates=collectScriptCandidates(messages);
      if(runtimeProfile!=="native-v1"&&scriptCandidates.length)return {kind:"failed",diagnostic:"output_execution_requires_review_no_replay"};
      const finalMessage=[...messages].reverse().find(message=>message.type==="ai"&&typeof message.content==="string"&&message.content.trim()!=="");
      return {kind:"success",completion:{text,...(finalMessage?.id?{finalMessageId:finalMessage.id}:{})}};
    }catch{return {kind:"uncertain",diagnostic:"remote_reconcile_unavailable"};}
  }

  /**
   * issue #3346 —— 这条 provider 下模型到底能不能看到图。
   *
   * 判据是**部署声明的内核模型 id 是否在 `KERNEL_MODEL_VISION_IDS` 里**，不是"我是
   * deep-agent 所以我能看图"。两个条件任一缺席 ⇒ false ⇒ `execute-run.ts` 走既有的
   * 诚实降级（明确告诉模型它这轮看不到图），而不是把图发给一个可能会静默忽略它的模型。
   * fail-closed 的理由逐字见 `ModelCallPort.supportsVision` 的文档。
   */
  supportsVision(modelProvider: string): boolean {
    const kernelModelId = this.config.kernelModelId ?? "";
    if (modelProvider !== DEEP_AGENT_PROVIDER_NAME || kernelModelId === "") return false;
    return this.config.visionModelIds?.has(kernelModelId) ?? false;
  }

  supportsLiveInterjections(): boolean {
    return Boolean(this.config.subtaskCallbackBaseUrl && this.config.subtaskCallbackKey);
  }

  supportsRequestAccounting():boolean {
    return this.supportsLiveInterjections();
  }
  private requestAccountingConfig(input:ModelCallInput):Record<string,unknown>{
    if(!this.supportsRequestAccounting() || !input.onProviderRequest)return {};
    if(input.auxiliaryModelOperation)return {model_request_accounting:{base_url:this.config.subtaskCallbackBaseUrl,
      org_id:input.auxiliaryModelOperation.orgId,operation_id:input.auxiliaryModelOperation.operationId,subject_kind:'auxiliary-model',call_purpose:'auxiliary'}};
    if(!input.orgId||!input.runId||!input.executionAttemptId||!input.executionLeaseEpoch)throw new ModelCallError("MODEL_CALL_FAILED","runtime_usage_ownership_unconfigured");
    return {model_request_accounting:{base_url:this.config.subtaskCallbackBaseUrl,
      org_id:input.orgId,run_id:input.runId,attempt_id:input.executionAttemptId,lease_epoch:input.executionLeaseEpoch,call_purpose:input.usageCallPurpose??"primary"}};
  }
  private nativeConfig(input: ModelCallInput): Record<string, unknown> {
    if (input.nativeSession === undefined) return {};
    const parsed = NativeSessionBindingRef.safeParse(input.nativeSession);
    if (!parsed.success || input.executionMode !== undefined || input.scriptProtocol !== undefined
      || !input.orgId || !input.runId || !input.executionAttemptId
      || !Number.isInteger(input.executionLeaseEpoch) || input.executionLeaseEpoch! < 1
      || !input.onSkillActivity) {
      throw new ModelCallError("MODEL_CALL_FAILED", "native_runtime_configuration_invalid");
    }
    return { [NATIVE_SESSION_CONFIG_KEY]: parsed.data };
  }

  private runControlConfig(input: ModelCallInput): Record<string, unknown> {
    if (input.executionMode === "text-only" || (!input.liveInterjections && !input.nativeSession)) return {};
    if (!this.supportsLiveInterjections() || !input.orgId || !input.runId) {
      throw new ModelCallError("MODEL_CALL_FAILED", "live interjection callback is not configured");
    }
    return { run_control_callback: { base_url: this.config.subtaskCallbackBaseUrl,
      key: this.config.subtaskCallbackKey, org_id: input.orgId, run_id: input.runId,
      ...(input.executionAttemptId ? { attempt_id: input.executionAttemptId } : {}),
      ...(input.executionPermissionRequestId ? { permission_request_id: input.executionPermissionRequestId } : {}),
      ...(input.executionLeaseEpoch !== undefined ? { lease_epoch: input.executionLeaseEpoch } : {}) } };
  }

  async complete(input: ModelCallInput): Promise<ModelCallCompletion> {
    return subtaskCallSignal.run(input.signal,async()=>{
      input.signal?.throwIfAborted();
      if (input.onSkillActivity) return this.completeWithProgress(input, async () => {});
      const { baseUrl, threadId, runId, deadline, pollIntervalMs, timeoutMs } = await this.startRun(input);
      await this.pollToTerminal(baseUrl, threadId, runId, deadline, pollIntervalMs, timeoutMs);
      return this.readCompletion(baseUrl, threadId, completionTurnKey(input.runId), input.skills);
    });
  }

  /**
   * Phase 14 F01 (`kernel-gateway` 契约束 UC-3，R4 A1 / I-3) -- 下发前健康检查,
   * `execute-run.ts` 在真正转发 run 之前调用。不配置地址（同 `startRun` 的既有判据）
   * 是 "unavailable"；探测本身不失败,只报告状态（`kernel-gateway.ts` 的 `err: 无`）。
   *
   * ⚠ 判据是**连得上**，不是**这条路径答"healthy"**：R4 A1 描述的故障是
   * 「服务未启动/网络故障」——传输层的不可达（连接被拒绝/超时/DNS 失败），不是
   * 「这个具体路径没有实现」。一个真正在运行、只是没长出 `/healthz` 这条路由的进程
   * （本仓大量测试用极简 `http.createServer` 直接内联替身 deep-agent-service,只认
   * `/threads` 系列几条路径，其它一律 404——不是每个测试作者都知道要补一条健康检查
   * 路由）仍然是"这个内核活着"，用 HTTP 状态码去判定会把"没实现这条路由"误判成
   * "服务不可用"，让一个原本会成功的 run 在下发前就被挡下。`fetch` 本身抛出
   * （连接被拒绝/DNS 失败/超时）才是唯一的 "unavailable" 判据；拿到任何 HTTP
   * 响应（即使是 404）都说明传输层是通的，报 "healthy"。
   *
   * `/healthz` 路径仍然按本仓约定探测（`health.controller.ts`、
   * `loopback-deep-agent-provider.ts`/`loopback-model-provider.ts` 都实现它）——真实
   * `apps/deep-agent-service` 部署预期也会长出这条路由，只是**探测判据不依赖它答
   * 2xx**，这样即使真部署这条路由暂时挂了（而进程本身没死），也不会被这道门误伤。
   *
   * `onDiagnosis`（2026-09-22）—— 这两个 `unavailable` 分支此前一个是裸 `return`、一个是
   * `catch {}`，把**唯一**能区分它们的信息（地址没配 vs. 配了但连不上、连不上的底层原因）
   * 整个吞掉；`execute-run.ts` 那条日志只有 `runId`/`modelProvider`，于是线上只剩「某个 run
   * 以 KERNEL_UNAVAILABLE 失败」这一句，排查必须上机器手工复现。回调把原因交回给调用方
   * 落日志，不改判定、不改用户可见文案、不改这次探测的任何判据。
   */
  async checkKernelHealth(
    _modelProvider?: string,
    onDiagnosis?: (detail: string) => void,
  ): Promise<KG.KernelHealthStatus> {
    if (this.config.baseUrl === "") {
      onDiagnosis?.("KERNEL_DEEP_AGENT_BASE_URL is not set for this deployment");
      return "unavailable";
    }
    try {
      await fetch(`${this.config.baseUrl}/healthz`, { method: "GET" });
      return "healthy";
    } catch (e) {
      onDiagnosis?.(
        `GET ${this.config.baseUrl}/healthz threw before any HTTP response: ` +
        (e instanceof Error ? e.message : "unexpected non-Error probe failure"),
      );
      return "unavailable";
    }
  }

  /**
   * #783 -- same run, same poll loop as `complete()`, plus one extra state read per
   * iteration to report tool-call progress AS IT HAPPENS. See this file's own header for
   * why this is `complete()`'s loop with a read added, not a second implementation of it.
   */
  async completeWithProgress(
    input: ModelCallInput,
    onProgress: (event: ModelCallProgressEvent) => Promise<void>,
    onDelta?: (delta: string, metadata?: ModelDeltaMetadata) => Promise<void>,
  ): Promise<ModelCallCompletion> {
    const { baseUrl, threadId, runId, deadline, pollIntervalMs, timeoutMs, completedToolIds } = await this.startRun(input);
    // #742 Gap 1: two sets, not one -- see `ToolCallEmittedIds`'s own doc for why a call
    // legitimately needs to pass through both phases without either suppressing the other.
    const emitted: ToolCallEmittedIds = { inProgress: new Set(completedToolIds), complete: new Set(completedToolIds) };

    if (input.onSkillActivity !== undefined || input.onToolProgress !== undefined || (this.config.streamEnabled === true && onDelta !== undefined)) {
      /*
       * ⚠ 这里有**两个**不变量，缺一条都会变成静默降级：
       *   (I) 流根本没建立起来（`streamed === false`：fetch 抛 / HTTP 非 2xx /
       *       content-type 不是 text/event-stream）→ 必须 fail closed，逐字不变；
       *   (II) 流**干净地结束了、但这一次读到的状态还不是终态**——这两件事字节层面
       *       无法区分：可能是状态端点还没翻，也可能是**代理 / LB 在一个干净的帧边界
       *       上把 SSE 掐了、而图还在继续产生 skill 事实**。此前这里落回下面那个轮询
       *       循环，而 `onSkillActivity` **全仓只被 `tryStreamRun` 消费**（轮询路径的
       *       `emitNewToolEvents` 只提取 tool 事件），后果是 run 报 success、技能事实
       *       册子缺页、没有任何人知道。所以落回的动作是**重开流**，不是只轮询：
       *       事实还在产生就接着收，流仍然打不开就落回 (I) 照旧抛。
       * 反证见 `tests/agent-runtime/workbench-skill-activity.test.ts` 的
       * "re-opens the stream instead of silently polling…"（撤掉本段即红：只收到 fact1）。
       *
       * 重开的代价与安全性对真实上游取过证（2026-09-10，langgraph-api 0.12.4 +
       * langgraph-runtime-inmem 0.32.4，本仓 `uv.lock` pin 的同一版本，真进程、非替身）：
       * 对一条**已落终态**的 run 重开 join 流 → HTTP 200 / text/event-stream /
       * **0 帧** / ~0.5s 后关闭（`ops.py` `Runs.Stream.join` 的静默超时分支重读 run、
       * 见到非 pending/running 即 break），**不重放历史事件** ⇒ 重开不会把已投递的事实
       * 投第二遍，也不会挂住。
       */
      while (true) {
        const streamed = await this.tryStreamRun(baseUrl, threadId, runId,
          async (delta, metadata) => { try { await onDelta?.(delta, metadata); } catch (error) { throw new ProgressDeliveryError(error); } },
          async (event) => { try { await onProgress(event); } catch (error) { throw new ProgressDeliveryError(error); } }, emitted, deadline, input.onSkillActivity, input.onToolProgress, input.onSkillActivityGap);
        if (streamed) {
          const status = await this.readRunStatus(baseUrl, threadId, runId);
          if (status === "success") {
            await this.emitNewToolEvents(baseUrl, threadId, onProgress, emitted);
            /* ⚠ 走 `readCompletion` 而不是只读终稿文本：#1747 起返回体要带
               `scriptCandidates`（`call_skill` 的工具结果里可能含脚本块）。
               这条**流式**分支若只返回 `{ text }`，脚本候选会被静默丢掉——
               症状是"挂了 skill 但没产出文件"，与 #1747 修的正是同一个形状。 */
            return await this.readCompletion(baseUrl, threadId, completionTurnKey(input.runId), input.skills);
          }
          if (status === "interrupted") {
            // DA-07b：停在 interrupt_on 等人裁决——不是失败。读 state 找出待批的调用。
            await this.emitNewToolEvents(baseUrl, threadId, onProgress, emitted);
            return this.readInterruptedCompletion(baseUrl, threadId);
          }
          if (status === "error" || status === "timeout") {
            await this.emitNewToolEvents(baseUrl, threadId, onProgress, emitted);
            throw new ModelCallError("MODEL_CALL_FAILED", `deep agent run ended with status "${status}"`);
          }
          // 干净 EOF + 非终态 = 上面 (II)。需要 skill 事实的 run 重开流继续收；
          // 只要文本 delta 的 run 维持既有语义（落回轮询，终稿不会丢）。
          // deadline 由下面的轮询循环统一判——重开只在还没到点时进行，
          // 不会把活性外包给上游的善意。
          if (input.onSkillActivity !== undefined && Date.now() < deadline) {
            await sleep(pollIntervalMs);
            continue;
          }
        }
        if (!streamed && input.onSkillActivity) {
          // 流根本没建立起来（不变量 I）。云端照旧 fail closed；本地版记一条缺页后落回
          // 轮询——轮询路径照样收 tool 事件与终稿，只是这一轮的 skill 溯源不完整。
          if (!this.skillActivityBestEffort) {
            throw new ModelCallError("MODEL_CALL_FAILED", "skill_activity_delivery_unavailable");
          }
          await this.noteSkillActivityGap(input.onSkillActivityGap);
        }
        break;
      }
    }

    const emitNewEvents = async (): Promise<void> =>
      this.emitNewToolEvents(baseUrl, threadId, onProgress, emitted);

    while (true) {
      await emitNewEvents();
      const status = await this.readRunStatus(baseUrl, threadId, runId);
      if (status === "success") break;
      if (status === "interrupted") {
        // DA-07b：等人裁决，不是失败。
        await emitNewEvents();
        return this.readInterruptedCompletion(baseUrl, threadId);
      }
      if (status === "error" || status === "timeout") {
        // One last read: a call that completed in the same instant the run turned terminal
        // must not be lost because this loop stops polling the moment it sees the status.
        await emitNewEvents();
        throw new ModelCallError("MODEL_CALL_FAILED", `deep agent run ended with status "${status}"`);
      }
      if (Date.now() >= deadline) {
        await emitNewEvents();
        throw new ModelCallError("MODEL_CALL_FAILED", `deep agent run did not reach a terminal state within ${timeoutMs}ms`);
      }
      await sleep(pollIntervalMs);
    }
    // Same race this file's `#654 阶段2b` sibling (`agui-bridge.ts`) already documented and
    // fixed once for deltas: the terminal status can be observed before the LAST tool-call
    // pair's `ToolMessage` is reflected in the same poll's state read. One more read here
    // closes it the identical way -- it never introduces a new race, only catches up.
    await emitNewEvents();

    return this.readCompletion(baseUrl, threadId, completionTurnKey(input.runId), input.skills);
  }

  /**
   * 终态之后**读一次** state，同时得到最终回复与 #1747 的候选脚本来源。
   *
   * 一次读而不是两次：两次分别读会拿到两个可能不同的快照，于是「回复」与「产生它的
   * 工具结果」可能来自不同时刻——那正是本仓一再栽的「同一事实取自两处」。
   */
  private async readCompletion(
    baseUrl: string, threadId: string, turnKey?: string, skills: readonly PinnedSkillContent[] = [],
  ): Promise<ModelCallCompletion> {
    const state = await this.readState(baseUrl, threadId);
    const messages = state.values?.messages ?? [];
    const turnId = turnKey === undefined ? undefined : turnMessageId(turnKey, "user");
    const boundary = turnId === undefined ? -1 : messages.findIndex(message => message.id === turnId && message.type === "human");
    const requirePin = turnId !== undefined && skills.some(skill => skill.package);
    if (requirePin && boundary < 0) {
      throw new ModelCallError("MODEL_CALL_FAILED", "missing_current_skill_execution_turn");
    }
    const text = describeModelCallLimit(readTurnReply(messages, turnKey));
    if (text.trim() === "") {
      throw new ModelCallError("MODEL_CALL_FAILED", "deep agent run succeeded but produced no assistant message");
    }
    const finalMessage = [...messages].reverse().find((message) => message.type === "ai" && typeof message.content === "string" && message.content.trim() !== "");
    const current = boundary >= 0 ? messages.slice(boundary + 1) : messages;
    if (requirePin) {
      const pinnedScriptCandidates = collectPinnedTurnScriptCandidates(current, turnId, skills, state.values?.files);
      return {
        text, finalMessageId: finalMessage?.id, scriptCandidates: pinnedScriptCandidates.map(candidate => candidate.text),
        pinnedScriptCandidates,
      };
    }
    return { text, finalMessageId: finalMessage?.id, scriptCandidates: collectScriptCandidates(current) };
  }

  /** `completeWithProgress` 的 tool 事件提取（原内联闭包提为方法，流式与轮询两条通路共用）。
   * emitted 只在 `onProgress` resolve 后标记——拒绝不得静默丢事件（"not best effort"）。 */
  private async emitNewToolEvents(
    baseUrl: string,
    threadId: string,
    onProgress: (event: ModelCallProgressEvent) => Promise<void>,
    emitted: ToolCallEmittedIds,
  ): Promise<void> {
    const state = await this.readState(baseUrl, threadId);
    const messages = state.values?.messages ?? [];
    // DA-16: ground-truth override -- see `realTodosSummary`'s own doc. `undefined` (real
    // state validation failed or todos absent) leaves the completed write_todos event's
    // args-derived `toolArgsSummary` exactly as `extractToolCallEvents` built it -- this is
    // additive, never a new way for the event to go missing.
    const realTodos = realTodosSummary(state.values?.todos);
    for (const { id, phase, event } of extractToolCallEvents(messages, emitted)) {
      const withRealTodos = phase === "complete" && event.toolName === "write_todos" && realTodos !== null
        ? { ...event, toolArgsSummary: realTodos }
        : event;
      await onProgress(withRealTodos);
      (phase === "in_progress" ? emitted.inProgress : emitted.complete).add(id);
    }
  }

  /**
   * DA-03：`POST /threads/:id/runs/stream?` 的 SSE 消费。返回 true = 流打开过且正常读完
   * （不保证 run 成功——终态判定归调用方）；false = 流根本没打开（HTTP 非 2xx / 传输错），
   * 调用方落回轮询。
   *
   * 解析刻意只认三种形状、其余静默跳过（fail-open 到轮询而不是猜）：
   *   · `event: messages` 且 data 为 `[chunk, metadata]`、chunk.content 是非空字符串、
   *     chunk 无 tool_call_id → 当作 AIMessageChunk 的 token 片段 → onDelta
   *   · 同一形状但 chunk 带 `tool_call_id` → 有 ToolMessage 落地 → 事件驱动地读一次
   *     state 提取 tool 事件对（语义与旧的定时轮询同源：仍从 state 提取、仍按 emitted
   *     去重）—— ⚠ 2026-08-23 人类第二轮引擎重评实测（D2）证实这条分支在真实 run 里
   *     几乎从不命中：90 条 messages-tuple chunk 里 0 条带 `tool_call_id`，工具调用
   *     实际只靠下面轮询循环的 `pollIntervalMs` 兜底读一次 state，不是逐次事件驱动。
   *   · `event: updates` 的 data 是 `{node_name: patch}` 形状的对象（不是数组）——同一份
   *     实测证据显示 engine 真的会在这个 stream_mode 下把 `tools` 节点的 patch 独立
   *     发出来（`{"tools":{"messages":[ToolMessage...],"todos":[...]}}`），一次 patch
   *     对应一次工具调用真正落地。见到 "tools" 键就立刻触发一次 state 读——这是上面
   *     那条"事实上失效"的分支之外，真正能让工具调用事件实时驱动记账（而不是等轮询
   *     周期）的信号。复用同一个 `emitNewToolEvents`/`extractToolCallEvents` 配对逻辑，
   *     不新建第二套解析或记账路径。
   *
   * ⚠ 事件形状按 LangGraph Platform 文档 + loopback 测试 + 2026-08-23 对真实
   * `apps/deep-agent-service` 的实测 SSE 采集（`.harness/state/deepagent-eval/
   * 2026-08-23-3d327c13/sse-and-thread-state-evidence-v2/01-sse-stream.txt`）锚定。
   * 形状不匹配的后果被设计成「退化为无 delta/无提前信号的轮询语义」，不会丢终稿、
   * 不会伪造流式。
   */
  private async tryStreamRun(
    baseUrl: string,
    threadId: string,
    runId: string,
    onDelta: (delta: string, metadata?: ModelDeltaMetadata) => Promise<void>,
    onProgress: (event: ModelCallProgressEvent) => Promise<void>,
    emitted: ToolCallEmittedIds,
    deadline: number,
    onSkillActivity?: (fact: SkillActivityFact) => Promise<void>,
    onToolProgress?: (progress: ToolProgressStream) => Promise<void>,
    onSkillActivityGap?: (note: string) => Promise<void>,
  ): Promise<boolean> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.max(0, deadline - Date.now()));
    try {
    let response: Response;
    try {
      response = await fetch(`${baseUrl}/threads/${threadId}/runs/${runId}/stream`, {
        method: "GET",
        headers: { accept: "text/event-stream" },
        signal: controller.signal,
      });
    } catch {
      return false;
    }
    if (!response.ok || response.body === null) {
      await response.body?.cancel();
      return false;
    }
    if (onSkillActivity && !response.headers.get("content-type")?.toLowerCase().startsWith("text/event-stream")) {
      await response.body.cancel();
      return false;
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        // issue #2098 —— **归一化行尾，再找帧边界**。SSE 规范（WHATWG）允许行以
        // CRLF / CR / LF 结束，而上游 `apps/deep-agent-service` 用的 sse-starlette
        // 3.3.4 默认就是 **CRLF**：真实帧分隔符是 `\r\n\r\n`，里面**不含** `\n\n`
        // 子串。所以下面那句 `indexOf("\n\n")` 对真引擎的字节**一帧都切不出来**——
        // 整条流被读完却一个事件都没解析出来，`tryStreamRun` 仍返回 true（流确实
        // 正常读完了），调用方于是直接走终态 → `readCompletion` 取整段终稿，
        // `agui-bridge` 零 delta → 控制器 `sawAnyDelta === false` → 前端收到**一条**
        // 装着整段答案的 `TEXT_MESSAGE_CONTENT`。这正是「全空十几秒后整段一次性出现、
        // 同时工具卡才冒出来」的真根因（工具卡同理：`emitNewToolEvents` 只剩终态那
        // 一次兜底调用）。
        //
        // ⚠ 这个 bug 能活下来，是因为**所有替身都说 LF**：`loopback-deep-agent-
        //   provider.ts:428` 与本目录反证套件 `deep-agent-stream.test.ts` 写的都是
        //   `\n\n`，于是「逐 token 真流式」的反证测试全绿，而真引擎零 delta。
        //   取证：`.harness/state/deepagent-eval/2026-08-23-3d327c13/sse-and-thread-
        //   state-evidence-v2/01-sse-stream.txt` 345 行**全部**以 `0d0a` 结尾；把
        //   那份原始字节逐帧回放给本解析器，CRLF 原样 → onDelta 0 次，仅把 `\r`
        //   剥掉 → onDelta 34 次（243 字符，+12.31s~+14.42s）。一位之差。
        //
        // 归一化放在**每轮对整个剩余 buffer** 做，而不是只对本次 decode 的分片做：
        // 一个 `\r\n` 可能被 TCP 分片从中间劈开（`\r` 落在上一片尾、`\n` 落在下一片
        // 头），只归一化分片会漏掉它；对整个 buffer 重复归一化是幂等的，那个残留的
        // `\r` 会在下一轮与新到的 `\n` 合并后被正确吃掉。
        //
        // 逐行解析那侧不需要动：`l.slice(5).trim()` 本来就会把行尾残留的 `\r` 吃掉，
        // 坏掉的**只有帧边界**这一处。
        buffer = (buffer + decoder.decode(value, { stream: true })).replace(/\r\n/g, "\n");
        let sep: number;
        while ((sep = buffer.indexOf("\n\n")) >= 0) {
          const rawEvent = buffer.slice(0, sep);
          buffer = buffer.slice(sep + 2);
          const dataLines = rawEvent
            .split("\n")
            .filter((l) => l.startsWith("data:"))
            .map((l) => l.slice(5).trim());
          if (dataLines.length === 0) continue;
          let parsed: unknown;
          try {
            parsed = JSON.parse(dataLines.join(""));
          } catch {
            if (onSkillActivity) throw new SkillActivityDeliveryError(new Error("skill_activity_stream_invalid"));
            continue;
          }
          if (/^event:\s*error\s*$/m.test(rawEvent)) throwPrivateCreditFailure(parsed);
          if (parsed && typeof parsed === "object" && "type" in parsed && parsed.type === "skill_activity") {
            try {
              const event = SkillActivityStream.parse(parsed);
              if (!onSkillActivity) throw new Error("skill_activity_writer_unavailable");
              await onSkillActivity(event.fact);
            } catch (error) { throw new SkillActivityDeliveryError(error); }
            continue;
          }
          /*
           * issue #3322 —— 工具**执行期间**的中间进展，走与 `skill_activity` 同一条
           * LangGraph `custom` 流、同一种信封形状（`ToolProgressStream`，契约里唯一一份声明）。
           *
           * ⚠ 故障纪律与上面那一支**相反**，这是有意的（见 `ModelCallInput.onToolProgress`）：
           * 那支是审计事实，投递不了要 fail closed；这支是有损展示采样，形状不合法就**丢掉
           * 这一条**并继续读流——因为一条进展格式不对而把整条 run 判失败，是拿一个纯展示
           * 信号去毁掉一次真的在成功推进的执行。丢弃不静默：`onToolProgress` 缺席时本来就
           * 不该收到这种帧，收到了照旧跳过（与本函数"只认几种形状、其余静默跳过"一致）。
           */
          if (parsed && typeof parsed === "object" && "type" in parsed && parsed.type === "tool_progress") {
            const progress = ToolProgressStream.safeParse(parsed);
            if (progress.success && onToolProgress) await onToolProgress(progress.data);
            continue;
          }
          if (Array.isArray(parsed)) {
            // messages-tuple 形状：[chunk, metadata]。
            if (parsed.length === 0) continue;
            const chunk = parsed[0] as { id?: unknown; content?: unknown; tool_call_id?: unknown; type?: unknown };
            if (typeof chunk.tool_call_id === "string" && chunk.tool_call_id !== "") {
              await this.emitNewToolEvents(baseUrl, threadId, onProgress, emitted);
              continue;
            }
            // 2026-09-06 人类实测（devapp）：用户在 run 进行中回复的「B」出现在了 **assistant
            // 气泡正文里**。messages-tuple 流不只带模型 token：图里任何节点追加进 `messages`
            // 的消息都会以同一形状流出来，包括 `harness.py` `InterjectionMiddleware` 注入的
            // 那条 `HumanMessage`（插话）。这里此前只看"有 content、没 tool_call_id"就当
            // 模型 token 喂给 onDelta，于是用户自己的话被当成 agent 说的。只认 AI 侧的
            // 两种 type（真引擎采集 `01-sse-stream.txt` 里出现的全部就是 `AIMessageChunk` 87
            // 条 + `ai` 3 条），其余（human / system …）静默跳过——同一条"形状不匹配就退化、
            // 不猜"的纪律。
            if (!isAiMessageChunkType(chunk.type)) continue;
            // Nested graphs belong to their task/tool trace, never the parent answer.
            const metadata = parsed[1] as { langgraph_checkpoint_ns?: unknown; checkpoint_ns?: unknown } | undefined;
            const namespace = metadata?.langgraph_checkpoint_ns ?? metadata?.checkpoint_ns;
            if (typeof namespace === "string" && (namespace.includes("|") || namespace.startsWith("tools:"))) continue;
            if (typeof chunk.content === "string" && chunk.content !== "") {
              await onDelta(chunk.content, { messageId: typeof chunk.id === "string" ? chunk.id : undefined });
            }
            continue;
          }
          // updates 形状：`{node_name: patch}`——一个 pregel 步骤更新了哪些节点。
          // 只认 "tools" 键，其余节点（各种 middleware 的 before_agent/before_model、
          // "model" 节点自身等）与工具调用可见性无关，静默跳过；`patch` 的具体字段
          // （`messages`/`todos`）留给 `emitNewToolEvents` 内部已有的 state 读 + 配对
          // 逻辑消费，这里不重新解析它。
          if (typeof parsed === "object" && parsed !== null) {
            const patch = parsed as Record<string, unknown>;
            const hasToolAnnouncement = Object.values(patch).some((value) => {
              if (!value || typeof value !== "object") return false;
              const messages = (value as { messages?: unknown }).messages;
              return Array.isArray(messages) && messages.some((message) =>
                message && typeof message === "object" && Array.isArray(message.tool_calls) && message.tool_calls.length > 0);
            });
            if (hasToolAnnouncement || ("tools" in patch && patch.tools !== null && patch.tools !== undefined)) {
              await this.emitNewToolEvents(baseUrl, threadId, onProgress, emitted);
            }
          }
        }
      }
      if (onSkillActivity && buffer.trim()) throw new SkillActivityDeliveryError(new Error("skill_activity_stream_incomplete"));
      return true;
    } catch (error) {
      if (error instanceof ModelCallError && (error.code === "CREDIT_REQUIRED" || error.code === "CREDIT_ACCOUNTING_UNAVAILABLE")) throw error;
      if (error instanceof ProgressDeliveryError) throw error.original;
      /*
       * 2026-09-22 —— 本地版把**溯源投递**的故障纪律从 fail-closed 放宽成 best-effort。
       * 判据来自契约（`skillActivityDeliveryDiscipline`），不是这里自己发明的条件。
       * 取证：用户那台机器 `logs/api.log` 里两条 run 失败**全部**是
       * `skill_activity_delivery_unavailable`——图还在跑、答案还在生成，却因为一条
       * 展示/溯源事实没送到而整轮判失败。放宽后这一支落回下面的轮询循环，终稿不会丢。
       * 缺页照记（`onSkillActivityGap`），云端一个字节都不变。
       */
      if (error instanceof SkillActivityDeliveryError) {
        if (!this.skillActivityBestEffort) throw error.original;
        await this.noteSkillActivityGap(onSkillActivityGap);
        return true;
      }
      if (onSkillActivity) {
        if (!this.skillActivityBestEffort) {
          throw new ModelCallError("MODEL_CALL_FAILED", "skill_activity_delivery_unavailable");
        }
        await this.noteSkillActivityGap(onSkillActivityGap);
        return true;
      }
      // 流中途断：run 还在服务端跑，调用方落回轮询——已交付的 delta 不回滚也不重发。
      return true;
    } finally {
      reader.releaseLock();
    }
    } finally { clearTimeout(timer); }
  }

  /** Shared by `complete()` and `completeWithProgress()`: validate config/provider, create
   * the thread and run, and hand back everything the poll loop needs. */
  private async startRun(input: ModelCallInput): Promise<{
    readonly baseUrl: string; readonly threadId: string; readonly runId: string; readonly completedToolIds: readonly string[];
    readonly deadline: number; readonly pollIntervalMs: number; readonly timeoutMs: number;
  }> {
    const { baseUrl, timeoutMs, pollIntervalMs } = this.config;
    if (baseUrl === "") {
      throw new ModelCallError(
        "MODEL_PROVIDER_NOT_CONFIGURED",
        "KERNEL_DEEP_AGENT_BASE_URL is not set for this deployment",
      );
    }
    if (input.modelProvider !== DEEP_AGENT_PROVIDER_NAME) {
      // Same double-checked discipline `DeepResearchModelProvider.complete` and
      // `ConfiguredModelProvider.complete` both already enforce: no fallback, ever.
      throw new ModelCallError(
        "MODEL_PROVIDER_NOT_CONFIGURED",
        `run pinned provider "${input.modelProvider}", this port only serves "${DEEP_AGENT_PROVIDER_NAME}"`,
      );
    }
    this.nativeConfig(input);
    const deadline = Date.now() + timeoutMs;
    const threadId = input.nativeSession
      ? await this.ensureThread(baseUrl, `native:${NativeSessionBindingRef.parse(input.nativeSession).bindingId}`)
      : input.threadId === undefined || input.threadId === ""
        ? await this.createThread(baseUrl)
        : await this.ensureThread(baseUrl, input.threadId);
    // Snapshot BEFORE submitting the new run: a post-submit read can already include
    // this attempt's newly completed tool, incorrectly suppressing its real event.
    const prior = input.threadId || input.resume || input.checkpointResume
      ? (await this.readState(baseUrl, threadId)).values?.messages ?? [] : [];
    const completedToolIds = prior.flatMap((message) => message.type === "tool" && typeof message.tool_call_id === "string"
      ? [message.tool_call_id] : []);
    const runId = await this.createRun(baseUrl, threadId, input);
    return { baseUrl, threadId, runId, deadline, pollIntervalMs, timeoutMs, completedToolIds };
  }

  /**
   * DA-04（#1749，rubric D4）：同一个 Chat thread 的每一轮都落进**同一个**远端
   * LangGraph thread——checkpointer 里的跨轮上下文（DA-02 接的 PostgresSaver）
   * 只有在 thread 稳定时才真正生效；此前每轮 createThread，持久化形同虚设。
   *
   * 做法：Chat threadId → 决定性派生一个 UUID 形状的远端 id（sha256 截断，
   * 版本/变体位按 RFC 4122 摆好——不是标准 uuid5，但决定性、无碰撞顾虑、格式合法，
   * 且**不需要一张映射表**：同输入永远同输出，映射关系本身就是纯函数，
   * 存表反而制造第二份事实）。然后 `POST /threads` 带 `if_exists: "do_nothing"`
   * 幂等创建——LangGraph Platform 的原生语义，首轮创建、后续复用，无竞态窗口。
   *
   * ⚠ 验证边界（同 DA-03 先例）：`if_exists` 语义按 Platform 文档 + loopback 测试
   * 锚定，真实 langgraph dev 实跑 outstanding。失败模式 fail-closed：HTTP 非 2xx
   * 即抛 MODEL_CALL_FAILED，不静默退回「每轮新 thread」——那会把「续聊坏了」
   * 伪装成「记性差」。
   */
  private async ensureThread(baseUrl: string, chatThreadId: string): Promise<string> {
    await assertCurrentRunLease();
    const remoteThreadId = deriveRemoteThreadId(chatThreadId);
    const response = await fetchWithTransportErrors(`${baseUrl}/threads`, {
      method: "POST",
      body: JSON.stringify({ thread_id: remoteThreadId, if_exists: "do_nothing" }),
    });
    if (!response.ok) {
      throw new ModelCallError("MODEL_CALL_FAILED", `deep agent thread ensure failed with HTTP ${response.status}`);
    }
    // 服务器是 thread id 的权威：真平台会回显请求的 id（幂等创建），此时连续性成立；
    // 一个不支持调用方指定 id 的上游（或测试假上游）会回自己分配的 id——那就用它的，
    // 这一轮照常工作，只是没有跨轮连续性。**不能**无视响应体硬用派生 id：上游没接受
    // 那个 id 时，后续所有按派生 id 的读写都会 404，把「上游不支持」放大成「run 全挂」。
    const body = (await response.json().catch(() => ({}))) as { thread_id?: string };
    return typeof body.thread_id === "string" && body.thread_id !== "" ? body.thread_id : remoteThreadId;
  }

  /** `complete()`'s own poll-to-terminal loop, extracted so `completeWithProgress` can
   * reuse the exact same termination logic without a second copy of it. */
  private async pollToTerminal(
    baseUrl: string, threadId: string, runId: string, deadline: number, pollIntervalMs: number, timeoutMs: number,
  ): Promise<void> {
    while (true) {
      const status = await this.readRunStatus(baseUrl, threadId, runId);
      if (status === "success") return;
      /*
       * issue #2893 —— `interrupted` 与 `error`/`timeout` 是**两件事**：前者是内核
       * 停下来等人裁决（`completeWithProgress` 那条路径为此专门返回 `interrupted`
       * 摘要，见上面的 DA-07b 分支），后者才是这次调用真的失败了。这条路径不返回
       * 摘要（`complete()` 的调用方没有 HITL 接管面，返回一个空文本会被它们当成
       * 「模型什么都没说」），但抛出的类型必须说清楚到底是哪一件——否则调用方只能
       * 去认 `detail` 里的措辞，而那是只该进日志的字符串。
       * ⚠ `detail` 文案与 `code` 一个字都没改：`classifyModelCallFailureReason` 的
       *   `/run ended with status/` 规则、以及按 `code` 落终态的既有 catch 点行为
       *   因此逐字不变（`ModelCallInterruptedError` 是 `ModelCallError` 的子类）。
       */
      if (status === "interrupted") {
        throw new ModelCallInterruptedError(`deep agent run ended with status "${status}"`);
      }
      if (status === "error" || status === "timeout") {
        throw new ModelCallError("MODEL_CALL_FAILED", `deep agent run ended with status "${status}"`);
      }
      if (Date.now() >= deadline) {
        throw new ModelCallError("MODEL_CALL_FAILED", `deep agent run did not reach a terminal state within ${timeoutMs}ms`);
      }
      await sleep(pollIntervalMs);
    }
  }

  /** DA-07b：从 thread state 找待批的调用——最后一个没有 ToolMessage 回应的 tool_call。
   * 找不到时如实返回占位名（"unknown"），绝不编参数。 */
  private async readInterruptedCompletion(baseUrl: string, threadId: string): Promise<ModelCallCompletion> {
    const response = await fetchWithTransportErrors(`${baseUrl}/threads/${threadId}`, { method: "GET" });
    if (response.ok) {
      const body = await response.json() as { interrupts?: unknown };
      const hasControl = (value: unknown, kind: string): boolean => {
        if (!value || typeof value !== "object") return false;
        if ((value as { kind?: unknown }).kind === kind) return true;
        return Object.values(value).some((item) => hasControl(item, kind));
      };
      if (hasControl(body.interrupts, "user_cancel")) return { text: "", cancelled: true };
      if (hasControl(body.interrupts, "user_pause")) return { text: "", paused: true };
    }
    return { text: "", interrupted: await this.readPendingApproval(baseUrl, threadId) };
  }

  private async readPendingApproval(
    baseUrl: string, threadId: string,
  ): Promise<{ toolName: string; argsSummary: string | null; skillStableName?: string | null; interrupt?: RestorableInterrupt; toolCallId?: string; toolArgsDigest?: string }> {
    return this.pendingApprovalFromState(await this.readState(baseUrl, threadId));
  }

  private pendingApprovalFromState(state:ThreadStateResponse){
    const messages = state.values?.messages ?? [];
    const answered = new Set<string>();
    for (const m of messages) {
      if (m.type === "tool" && typeof m.tool_call_id === "string") answered.add(m.tool_call_id);
    }
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const m = messages[i]!;
      if (m.type !== "ai" || !Array.isArray(m.tool_calls)) continue;
      for (const call of m.tool_calls) {
        const id = typeof call.id === "string" ? call.id : null;
        const name = typeof call.name === "string" ? call.name : null;
        if (id === null || name === null || answered.has(id)) continue;
        // issue #2767 -- 直接从原始 args 对象读 `skill_stable_name`，不是从下面
        // `argsSummary`（可能被截断的摘要文本）反解析。非 call_skill 的中断
        // （三个具名虚拟工具）没有这个字段，`skillStableName` 保持 undefined。
        const args = normalizeAgentInterruptArgs(name, call.args);
        const skillStableName = name === DEEP_AGENT_HITL_TOOL_NAME
          && typeof args === "object" && args !== null && !Array.isArray(args)
          && typeof (args as Record<string, unknown>).skill_stable_name === "string"
          ? (args as Record<string, unknown>).skill_stable_name as string
          : undefined;
        const restorable = RestorableInterrupt.safeParse({ toolName: name, args });
        return {
          ...(restorable.success ? { interrupt: restorable.data } : {}),
          toolName: name, toolCallId: id, toolArgsDigest: toolArgumentsDigest(call.args) ?? undefined,
          argsSummary: args === undefined ? null : summarizeProgressText(JSON.stringify(publicExecutionPayload(JSON.stringify(args))), 4000),
          ...(skillStableName === undefined ? {} : { skillStableName }),
        };
      }
    }
    return { toolName: "unknown", argsSummary: null };
  }

  private async createThread(baseUrl: string): Promise<string> {
    await assertCurrentRunLease();
    const response = await fetchWithTransportErrors(`${baseUrl}/threads`, { method: "POST", body: "{}" });
    const body = (await response.json()) as { thread_id?: string };
    if (!response.ok || !body.thread_id) {
      throw new ModelCallError("MODEL_CALL_FAILED", `deep agent thread creation failed with HTTP ${response.status}`);
    }
    return body.thread_id;
  }

  private async createRun(baseUrl: string, threadId: string, input: ModelCallInput): Promise<string> {
    await assertCurrentRunLease();
    // DA-07b：resume 模式——向停在 interrupt 的既有 run 提交裁决，绝不重发用户输入
    // （重发会让引擎把同一条消息处理两遍）。resume 形状 {"decisions":[...]} 是 0.7.6
    // HumanInTheLoopMiddleware 的实测契约（裸列表 TypeError，见 deep-agent-service
    // 的 test_harness.py 存档）。
    // UX-9 D4：edit 决策的实测形状（同一中间件源码的 EditDecision TypedDict）：
    // {type:"edit", edited_action:{name:str, args:dict}}。args 在这里从存储的 JSON
    // 文本解析并校验为普通对象——坏 JSON / 非对象抛 ModelCallError（fail closed），
    // 绝不静默降级成 approve 放行一个没人看过的动作。
    if (input.resume !== undefined) {
      let decision: Record<string, unknown>;
      if (input.resume.decision === "edit") {
        let args: unknown;
        try {
          args = JSON.parse(input.resume.editedAction.argsJson);
        } catch {
          throw new ModelCallError("MODEL_CALL_FAILED", "HITL edit resume: stored editedArgs is not valid JSON");
        }
        if (typeof args !== "object" || args === null || Array.isArray(args)) {
          throw new ModelCallError("MODEL_CALL_FAILED", "HITL edit resume: stored editedArgs is not a JSON object");
        }
        decision = { type: "edit", edited_action: { name: input.resume.editedAction.name, args } };
      } else {
        decision = { type: input.resume.decision };
      }
      if (input.referenceDispatchObserver) { verifyReferenceDispatch(input); await revalidateReferenceDispatch(input); }
      const response = await fetchWithTransportErrors(`${baseUrl}/threads/${threadId}/runs`, {
        method: "POST",
        body: JSON.stringify({
          assistant_id: ASSISTANT_ID,
          stream_mode: ["messages-tuple", "updates", "custom"],
          command: { resume: { decisions: [decision] } },
          // issue #2768 -- a resume is the SAME run's next model call, and `call_skill`'s
          // ONLY source of "which skills are pinned to this run" is `configurable.org_skills`
          // (`tools.py`'s `_read_org_skills`, read fresh from THIS request's config -- it is
          // NOT carried over from the run's first, pre-interrupt request). Before this fix,
          // resume sent no `org_skills` at all (see `createRun`'s NEW-run branch below,
          // which always sends it): the very call that was interrupted specifically so a
          // human could approve `call_skill` would, once approved, immediately execute
          // `call_skill` against an EMPTY skill table and answer "未知技能" -- the model then
          // reports success anyway (its own words, not a tool result), and no script/file is
          // ever produced. Reproduced against a real `langgraph dev` kernel: identical resume
          // requests, differing only in this `config` key, produce the real skill's script
          // block vs. "未知技能「pdf-create」" (see PR body for the two capture files).
          // `script_protocol` mirrors the SAME "resume is the next model call" fact the
          // NEW-run branch already sends; `org_skills` is the one this bug was about.
          //
          // ⚠ 2026-09-05（#2776 遗留清理，与本 issue #2779 无关）：`ModelCallInput.
          // disableTaskAutoClassify`/`ClaimedAgentRun.disableTaskAutoClassify` 已随
          // "总是先计划"手动开关一起删除（composer: remove manual 任务模式/总是先计划
          // toggles，#2770/#2776），这里之前留了一条悬空引用（`input.disableTaskAutoClassify`
          // 在删除后已经不是 `ModelCallInput` 上的字段），main 上 `pnpm turbo run typecheck
          // --filter=@repo/api` 因此是红的——顺手清掉，不是本 PR 的功能改动。
          config: {
            configurable: {
              ...this.nativeConfig(input),
              ...this.runControlConfig(input),
              ...this.requestAccountingConfig(input),
              ...pinnedModelConfig(input),
              org_skills: toWireSkills(input.skills),
              ...(input.runId && input.skills?.some(skill => skill.package)
                ? { skill_handoff_turn_id: turnMessageId(input.runId, "user") } : {}),
            // #3749 R2：本轮不挂载的工具（画布请求不需要 skill 工具；见 tool_budget.py）
            ...(input.excludedTools && input.excludedTools.length > 0 ? { excluded_tools: [...input.excludedTools] } : {}),
              ...(input.executionMode === undefined ? {} : { [SC.EXECUTION_MODE_CONFIG_KEY]: SC.RestrictedExecutionMode.parse(input.executionMode) }),
              ...this.subtaskConfig(input),
              ...this.memoryConfig(input),
              ...(input.scriptProtocol === undefined ? {} : { script_protocol: input.scriptProtocol }),
              // Phase 14 后续 A（#2755）：resume 是同一个 run 的"下一次 ModelCallInput"，上一次
              // 检查点消费到的插话在这里回灌内核——`harness.py` 的 `InterjectionMiddleware`
              // 在恢复后的下一次模型调用前读 `configurable.interjection` 注入并重规划。
              // ⚠ 缺席时这个键不出现，其余键（`org_skills` 等）逐字不受影响。
              ...(input.interjection === undefined ? {} : {
                [KERNEL_INTERJECTION_CONFIGURABLE_KEY]: input.interjection,
              }),
              // issue #2767 -- resume 同样是这个 run 的"下一次内核调用"，`hitl_skill_names`
              // 必须跟着投影，否则 resume 之后内核对 `call_skill` 又会退回"每次都
              // interrupt"的 fail-closed 默认——L2 skill 经编辑/裁决后继续跑还用得上它。
              // ⚠ 缺席时这个键不出现，同上面 `interjection` 的既有纪律。
              ...(input.hitlSkillNames === undefined ? {} : {
                [KERNEL_HITL_SKILLS_CONFIGURABLE_KEY]: input.hitlSkillNames,
              }),
              // issue #3132 —— resume 同理：计划确认阈值必须跟着投影，否则用户确认后
              // 续跑的那一段内核又会退回「这道门没启用」。⚠ 缺席时这个键不出现。
              ...(input.planConfirmMinSteps === undefined ? {} : {
                [PLAN_CONFIRM_MIN_STEPS_CONFIGURABLE_KEY]: input.planConfirmMinSteps,
              }),
            },
          },
        }),
      });
      const body = (await response.json()) as { run_id?: string };
      if (!response.ok || !body.run_id) {
        throw new ModelCallError("MODEL_CALL_FAILED", `deep agent resume failed with HTTP ${response.status}`);
      }
      await observeReferenceDispatch(input, { kind: "checkpoint-resume-observed", remoteRunId: body.run_id, remoteThreadId: threadId });
      await input.onRemoteRunStarted?.(body.run_id, threadId);
      return body.run_id;
    }

    // issue #2836 —— 每条消息带 `wsx-turn:<runId>:…` id（`turnMessageId`）：远端
    // `TurnWindowMiddleware`（harness.py）靠这个前缀识别"本轮"，把上一轮以前累积在
    // checkpointer 里的消息删掉。此前远端线程无上限累积 + 这里每轮重发历史 ⇒ 同一段
    // 对话在 prompt 里两份、8 轮 50k tokens，devapp 画布一轮 300+ 秒的根因。
    // 同一 runId 内 id 唯一（h<i> 按位置），跨 run 前缀不同；不用 chat_messages.id
    // 是因为 history 里还有 L2 摘要/trace/文件上下文这类没有持久 id 的伪消息。
    const turnKey = turnMessageKey(input.runId);
    const messages: { role: string; content: string | readonly WireContentPart[]; id: string }[] = [];
    if (input.system.trim() !== "") {
      messages.push({ role: "system", content: input.system, id: turnMessageId(turnKey, "system") });
    }
    (input.history ?? []).forEach((turn, i) => {
      messages.push({ role: turn.role, content: turn.content, id: turnMessageId(turnKey, `h${i}`) });
    });
    /*
     * issue #3346 —— 本轮随消息发出的图片，跟着 user 消息进内核。
     *
     * `execute-run.ts` 只在 `supportsVision` 报 true 时才填 `input.images`（见上面那个
     * 方法），所以这里非空 ⇔ 部署已声明内核模型看得见图。没有图时 content 保持**字符串**
     * 形态，与本次改动之前逐字节相同——不给纯文本轮次换报文形状。
     *
     * 形状是 OpenAI 兼容的 content part 列表，LangChain 的 `ChatOpenAI`
     * （`deep_agent_service/model.py`）原样透传给百炼；编码函数是 `model-vision-wire.ts`
     * 里那一份，与 `ConfiguredModelProvider` 共用，不在这里抄第二份。
     */
    const images = input.images ?? [];
    const userContent: string | readonly WireContentPart[] = images.length === 0
      ? input.user
      : [{ type: "text", text: input.user } as const, ...images.map(toImagePart)];
    messages.push({ role: "user", content: userContent, id: turnMessageId(turnKey, "user") });

    const serializedBody = JSON.stringify({
        assistant_id: ASSISTANT_ID,
        // 生产无流式的根因（2026-08-23 人类实测报告 → 静态定位）：创建 run 时不带
        // stream_mode，LangGraph 的 join 流（GET /runs/:id/stream）默认只回放 values
        // 状态快照——没有逐 token 的 messages 事件，tryStreamRun 的解析器（只认
        // messages-tuple 的 [chunk, metadata] 形状）全部跳过，零 delta，按设计静默
        // 回退轮询。修法是在**创建时**声明要什么流：messages-tuple 逐 token。
        // 对不消费流的调用（complete()）无害——事件只是被缓存，没人读而已。
        // 2026-08-23 人类第二轮引擎重评（D2，见 `.harness/state/deepagent-eval/
        // 2026-08-23-3d327c13/scoring-rationale.md`）：activity 探针修好后证实 engine
        // 原生真的会在 `updates` stream_mode 下发出独立的 `tools` 节点事件（每条带
        // tool_call_id/name/content/status，见该目录 `01-sse-stream.txt` 第 118/121/195
        // 行），但这条链路此前只请求了 `messages-tuple`——`tryStreamRun` 里判断"有 Tool
        // Message 落地"的唯一信号是 messages-tuple chunk 携带 `tool_call_id`，而同一份
        // 实测证据显示这个字段在真实 run 里从未出现在 messages-tuple chunk 上（90 条
        // messages 事件里 0 条带 tool_call_id）——那条触发路径形同虚设，工具调用可见性
        // 实际只靠轮询循环每 `pollIntervalMs` 兜底读一次 state，不是逐次事件驱动。
        // 加上 "updates" 后，`tryStreamRun` 新增对象形状（{node_name: patch}）的分支：
        // 见到 "tools" 节点的 patch 就立刻触发一次 `emitNewToolEvents`——复用既有的
        // state 读 + `extractToolCallEvents` 配对逻辑，不新建第二套记账路径。
        stream_mode: ["messages-tuple", "updates", "custom"],
        ...(input.checkpointResume ? { command: { resume: true } } : { input: { messages } }),
        config: {
          configurable: {
              ...this.nativeConfig(input),
              ...this.runControlConfig(input),
              ...this.requestAccountingConfig(input),
              ...pinnedModelConfig(input),
            org_skills: toWireSkills(input.skills),
            ...(input.runId && input.skills?.some(skill => skill.package)
              ? { skill_handoff_turn_id: turnMessageId(turnKey, "user") } : {}),
            // #3749 R2：本轮不挂载的工具（画布请求不需要 skill 工具；见 tool_budget.py）
            ...(input.excludedTools && input.excludedTools.length > 0 ? { excluded_tools: [...input.excludedTools] } : {}),
            ...(input.executionMode === undefined ? {} : { [SC.EXECUTION_MODE_CONFIG_KEY]: SC.RestrictedExecutionMode.parse(input.executionMode) }),
            /*
             * #1747 —— 脚本执行协议原样转发给远端。
             *
             * 远端的 `call_skill` 发起的是一次**独立的**子模型调用，system prompt 是
             * skill 正文，收不到上面那条 system 消息。协议只能作为 per-run 配置过去，
             * 和 `org_skills` 一样走 LangGraph 自己的 `configurable` 通道。
             *
             * ⚠ 缺席时这个键**不出现**——远端读不到就完全按改动前的方式跑（T2）。
             *   协议正文的唯一事实源在 `run-script-with-retries.ts`，Python 侧不写副本。
             */
            ...(input.scriptProtocol === undefined ? {} : { script_protocol: input.scriptProtocol }),
            /*
             * issue #2770 —— 这里曾按 issue #2667 透传 `disable_task_auto_classify`
             * （前端「每次都先计划」开关关掉这一次 run 的自动判类）。该开关连同它在
             * web → api 的整条来源已删：`TaskClassifierMiddleware` 无条件挂载（Phase 14
             * F02），要不要先计划由内核判。远端 `harness.py` 仍防御性地读这个键（缺席 =
             * 未覆盖，只剩 golden 测试当 seam 用），本层不再产生它。
             */
            /*
             * Phase 14 后续 A（#2755）：待投递内核的插话（形状 = 契约 `KernelInterjection`，
             * 键名 = 契约 `KERNEL_INTERJECTION_CONFIGURABLE_KEY`，两侧 parity 测试机械比对）。
             * 新建 run 这条分支实际很少带它（插话只在 run 已经在跑之后才会有，见
             * `interjection-handling.ts` 头注），但 provider 不该知道这条时序——字段在就投影。
             * ⚠ 缺席时这个键**不出现**（T2 锁：`deep-agent-produces-files.test.ts`）。
             */
            ...(input.interjection === undefined
              ? {}
              : { [KERNEL_INTERJECTION_CONFIGURABLE_KEY]: input.interjection }),
            /*
             * issue #2767 —— 本次 run 挂载集合里等级为 L2 的 skill 名单，键名 = 契约
             * `KERNEL_HITL_SKILLS_CONFIGURABLE_KEY`。`harness.py` 的
             * `_call_skill_requires_hitl` 谓词读它决定要不要为这次 `call_skill`
             * interrupt——键缺席时内核 fail-closed 成"每次都停"，所以这里**只有
             * `execute-run.ts` 真算出了这个列表才投影**，不是无条件传空数组（空数组
             * 与"没有 L2 skill"同义，但"没算过"与"算出来是空"是两件不同的事，前者
             * 缺席更诚实）。
             */
            ...(input.hitlSkillNames === undefined
              ? {}
              : { [KERNEL_HITL_SKILLS_CONFIGURABLE_KEY]: input.hitlSkillNames }),
            /*
             * issue #3132（B7）—— 计划确认门的阈值，键名 = 契约
             * `PLAN_CONFIRM_MIN_STEPS_CONFIGURABLE_KEY`。`harness.py` 的
             * `_write_todos_requires_plan_confirmation` 谓词读它决定首次 `write_todos`
             * 要不要 interrupt。⚠ 缺席时内核 **fail-open**（一次都不拦），与上面
             * `hitl_skill_names` 的方向相反——见 `ModelCallInput.planConfirmMinSteps` 头注。
             */
            ...(input.planConfirmMinSteps === undefined
              ? {}
              : { [PLAN_CONFIRM_MIN_STEPS_CONFIGURABLE_KEY]: input.planConfirmMinSteps }),
            /*
             * issue #2664 -- `spawn_async_task` 需要知道①把子任务信息 POST 去哪
             * （`subtask_callback_base_url`，本进程自己的地址）、②带哪把共享密钥
             * （`subtask_callback_key`，`subtask-run.controller.ts` 校验的同一个值）、
             * ③子任务归属哪个父 run（`org_id`/`parent_run_id`，来自这次 `ModelCallInput`
             * 本身——见该类型自己的文档）。三者任一缺席，`spawn_async_task` 都退化为诚实
             * 报告"无法派发"，不是这里要处理的分支（见该工具自己的文档）。
             *
             * ⚠ 这四个键必须**一起**出现或**一起**不出现：`org_id`/`parent_run_id` 只
             * 在配了回调地址时才有意义，之前误写成独立条件，导致没配回调的调用（包括
             * 每次真实执行——`executeQueuedRuns` 总会传 `orgId`/`runId`）也会带上它俩，
             * 破坏了 T2 锁的"没挂 skill 时 configurable 逐字不变"（`deep-agent-produces-
             * files.test.ts`，2026-09-04 CI 抓到）。
             */
            ...this.subtaskConfig(input),
              ...this.memoryConfig(input),
          },
        },
    });
    if (input.referenceDispatchObserver) {
      if (input.checkpointResume) verifyReferenceDispatch(input);
      else verifyReferenceDispatch(input, (JSON.parse(serializedBody) as { input: { messages: typeof messages } }).input.messages, input.system.trim() !== "" ? 1 : 0);
      await revalidateReferenceDispatch(input);
    }
    const response = await fetchWithTransportErrors(`${baseUrl}/threads/${threadId}/runs`, { method: "POST", body: serializedBody });
    const body = (await response.json()) as { run_id?: string };
    if (!response.ok || !body.run_id) {
      throw new ModelCallError("MODEL_CALL_FAILED", `deep agent run submission failed with HTTP ${response.status}`);
    }
    await observeReferenceDispatch(input, { kind: input.checkpointResume ? "checkpoint-resume-observed" : "message-dispatch-observed", remoteRunId: body.run_id, remoteThreadId: threadId });
    await input.onRemoteRunStarted?.(body.run_id, threadId);
    return body.run_id;
  }

  /**
   * issue #2842 —— run 的"有效"终态。langgraph-api 0.12.4（uv.lock 锁定，devapp 同版）
   * 实测：一个停在 `interrupt_on` 等人裁决的 run，`GET /threads/:id/runs/:runId` 报的是
   * **`success`**，只有 `GET /threads/:id` 的 `status` 是 `interrupted`（`interrupts` 里
   * 有 action_requests，state 的 `next` 停在 `HumanInTheLoopMiddleware.after_model`）。
   * 此前三条终态路径都只看 run 状态，`success` 就去读终稿 ⇒ 没有 AI 文本 ⇒
   * MODEL_CALL_FAILED"produced no assistant message"——三个具名 HITL 虚拟工具
   * （confirm_task_intent / fill_run_params / choose_execution_option）与 L2 skill 的
   * `call_skill` interrupt 在 UI 上一律显示成「模型这次没能返回可用结果」（2026-09-06
   * 本地真栈实测，未改动的 main 同样复现）。
   *
   * 修法：run 报 `success` 时再看一眼 thread——`status === "interrupted"` 或 `interrupts`
   * 非空 ⇒ 按 `interrupted` 处理。只在 `success` 时多这一次读（其它状态语义不变）；
   * thread 读不到（非 2xx——本仓大量极简假上游只实现 `/threads/:id/runs` 与 `/state`）
   * 按"没有中断"处理，与本次改动前逐字相同，不把一条缺失的测试路由放大成 run 失败。
   */
  private async readRunStatus(baseUrl: string, threadId: string, runId: string): Promise<string> {
    const response = await fetchWithTransportErrors(`${baseUrl}/threads/${threadId}/runs/${runId}`, { method: "GET" });
    if (!response.ok) {
      throw new ModelCallError("MODEL_CALL_FAILED", `deep agent run status read failed with HTTP ${response.status}`);
    }
    const body = (await response.json()) as RunStatusResponse;
    throwPrivateCreditFailure(body);
    const status = body.status ?? "unknown";
    if (status === "success" && (await this.readThreadInterrupted(baseUrl, threadId))) return "interrupted";
    return status;
  }

  private async readThreadInterrupted(baseUrl: string, threadId: string): Promise<boolean> {
    const response = await fetchWithTransportErrors(`${baseUrl}/threads/${threadId}`, { method: "GET" });
    if (!response.ok) return false;
    const body = (await response.json().catch(() => ({}))) as {
      status?: unknown; interrupts?: Record<string, unknown> | null;
    };
    if (body.status === "interrupted") return true;
    return body.interrupts !== null && typeof body.interrupts === "object" && Object.keys(body.interrupts).length > 0;
  }

  /** #783: extracted so `completeWithProgress`'s `emitNewEvents` can read the SAME endpoint
   * mid-run instead of `readFinalReply` being the only caller. */
  private async readState(baseUrl: string, threadId: string): Promise<ThreadStateResponse> {
    const response = await fetchWithTransportErrors(`${baseUrl}/threads/${threadId}/state`, { method: "GET" });
    if (!response.ok) {
      throw new ModelCallError("MODEL_CALL_FAILED", `deep agent thread state read failed with HTTP ${response.status}`);
    }
    return (await response.json()) as ThreadStateResponse;
  }

}

/** 最后一条非空 `AIMessage` 的正文。#1747 把它从方法改成纯函数：`readCompletion` 要在
 * **同一份** state 快照上同时取回复与候选来源，再读一次 HTTP 就是取自两个时刻。 */
/**
 * issue #3243 —— **一轮 run 的助手正文只有一份事实。**
 *
 * 人类 2026-09-09 devapp 实测：要求生成 10 个画布模板，生成过程中一个一个都看见了，
 * run 一结束画布全部消失，刷新后一个也没有，而最后那句「所有 10 个画布模板现已完整
 * 交付」是真的——交付物确实产出过。
 *
 * 根因是这条通路上「助手这一轮说了什么」被算了两遍，两遍算的不是同一件事：
 *
 *  ① **用户看见的**：`tryStreamRun` 把远端 messages-tuple 流里**本轮每一条顶层 AI
 *     消息**的 token 喂给 `onDelta`（嵌套子图按 `checkpoint_ns` 显式排除——「Nested
 *     graphs belong to their task/tool trace, never the parent answer」）。分步产出的
 *     10 个画布就是这样一个一个画出来的。
 *  ② **落库的**：`readCompletion` 此前取 `readFinalReply` —— 只有**最后一条**非空 AI
 *     消息。那条恰恰是纯文字总结，一个 ```canvas 围栏都没有。
 *
 * 于是前端 `restoreFinalMessages` 在 run 收尾时用 ② 顶替 ①，画布当场消失；刷新读
 * `chat_messages` 同样什么都没有（`chat_messages` 行本来就要等 writeback 才写，
 * 见 `writeback.ts`）。**修法不是让两处各自算对，是收敛成一处**：落库正文由
 * **同一批消息**构造——用户看见哪些，就落库哪些。
 *
 * 本轮的边界用 `turnMessageId(turnKey, "user")` 这个锚点确定（`reconcileExistingRun`
 * 早就在用同一个锚点，不是新造的判据）。**锚点找不到就退回旧行为**（最后一条 AI
 * 消息）——那时无法区分本轮与历史轮，把历史回复也拼进来会让上一轮的答案凭空重现，
 * 比少拼更坏。这是诚实降级，不是猜。
 */
/**
 * 原生链路的步数熔断（`harness.py` 的 `ModelCallLimitMiddleware(run_limit=25,
 * exit_behavior="end")`）到点时，注入的"最终回复"是库自己拼的裸英文——
 * `Model call limits exceeded: run limit (25/25)`（`langchain.agents.middleware.
 * model_call_limit._build_limit_exceeded_message`，逐字核对过源码，不是猜的）。
 *
 * `harness.py` 挂这道熔断时的注释原话是"用户看到的是「预算耗尽的明确通告」"——
 * 但库不提供自定义消息文案的钩子，那句英文原样流到了用户屏幕上，这条承诺从没被
 * 真正兑现过。这里在**读完成文本的唯一入口**上补上翻译：库文案是固定格式
 * （`Model call limits exceeded: ` 前缀 + 逗号分隔的 `xxx limit (a/b)` 列表），
 * 按前缀识别，翻成一句读得懂的中文说明，不改变"这轮到此为止"这件事本身。
 *
 * 识别不到就原样返回——这里只翻译**认得出来**的那一种库文案，不是猜着翻译
 * 任何看起来像限额的英文句子。
 */
const MODEL_CALL_LIMIT_PREFIX = "Model call limits exceeded:";

export function describeModelCallLimit(text: string): string {
  if (!text.trim().startsWith(MODEL_CALL_LIMIT_PREFIX)) return text;
  return "这一轮用掉的模型调用次数已经到了单次任务的上限，我先停在这里——"
    + "可以把已经做完的部分继续往下推进，或者换一种更聚焦的说法重新开始这个任务。";
}

export function readTurnReply(messages: readonly ThreadMessage[], turnKey?: string): string {
  if (turnKey === undefined) return readFinalReply(messages);
  const anchor = messages.findIndex((message) => message.id === turnMessageId(turnKey, "user"));
  if (anchor < 0) return readFinalReply(messages);
  return joinTurnAssistantBodies(messages.slice(anchor + 1));
}

/**
 * issue #3386 —— **正文只能来自被授权进入正文的那个通道。**
 *
 * 本轮的消息序列里，`human` 位只有一个合法占用者：这一轮的用户提问，而它是
 * `readTurnReply` 用来切本轮的**锚点**，切完就在 `messages[0]` 之前了。所以传进本函数
 * 的消息里再出现任何 `human`，按构造它**不可能是用户说的**——只能是运行时内部环节
 * 注入进 `messages` 的（今天是 deepagents `RubricMiddleware` 的质检返工：库源码
 * `rubric.py::_compose_update` 把 grader 的 `explanation` 包成
 * `HumanMessage(name="rubric_grader")` 塞回 `messages` 并 `jump_to: "model"`）。
 *
 * 这里刻意**不认** `name === "rubric_grader"` 这个具体标记，也不匹配任何措辞：判据是
 * **来源**——「本轮里非用户的 human 消息 = 一次内部注入」。于是
 *
 *  · 该注入**之前**的 AI 正文 = 已被内部环节判为要返工的**旧草稿**，它已经被取代，
 *    不是这一轮的答案；
 *  · 该注入**之后**的 AI 正文 = 面向用户的现行答案。
 *
 * 正文因此只取**最后一次内部注入之后**的 AI 消息。没有内部注入时（绝大多数轮）一条
 * 消息都不少，#3243 的「分步产出的 10 个画布都要留」逐字不变。
 *
 * 修的是人类 2026-09-11 devapp 实测的 P0：用户读完一份回复后，正文里紧接着又出现
 * 「感谢 grading 反馈……并非编造。以下是修正后的完整回复」——旧草稿与返工稿被
 * `\n\n` 拼成了一条，用户不知道该信哪一份，还把一句自证清白读成了自认编造。
 * 未来任何新的 middleware 只要也往 `messages` 里注入，同一条判据一样接住，
 * 不需要为它的新措辞补黑名单。
 */
export function joinTurnAssistantBodies(messages: readonly ThreadMessage[]): string {
  let bodies: string[] = [];
  for (const message of messages) {
    if (message?.type === "human") {
      // 内部注入 ⇒ 之前累积的都是被取代的旧草稿，整段作废重来。
      bodies = [];
      continue;
    }
    if (message?.type !== "ai") continue;
    if (typeof message.content !== "string") continue;
    bodies.push(message.content);
  }
  // issue #3389 —— 「若干段助手正文 → 这一轮的一段正文」的拼法只定义在
  // `assistant-body-composition.ts`（trim / 丢空段 / 逐字去重 / 空行拼接）。这里只负责
  // 「哪些消息算这一轮的助手正文」（AI 侧、字符串正文，且在最后一次内部注入之后）。
  // 拼法留在这里各写一遍，就是同一个事实声明在两处——本仓头号病。
  return composeAssistantBodies(bodies);
}

/**
 * `turnMessageKey` 在 `runId` 缺席时会造一个随机 key——那与 `buildBody` 当时用的那个
 * 不是同一个，拿它去找锚点必然落空。所以这里只在**真的有 runId** 时给出 turn key，
 * 其余情况显式返回 `undefined` 走上面那条诚实降级，不用一个注定对不上的值假装有据。
 */
function completionTurnKey(runId: string | undefined): string | undefined {
  return runId !== undefined && runId !== "" ? runId : undefined;
}

function readFinalReply(messages: readonly ThreadMessage[]): string {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i];
    if (message?.type === "ai" && typeof message.content === "string" && message.content.trim() !== "") {
      return message.content;
    }
  }
  return "";
}

/** Chat threadId → 远端 thread id 的决定性派生。见 `ensureThread` 的注释。 */
/**
 * issue #2836 —— 与 `apps/deep-agent-service/.../harness.py` 的 `TURN_MESSAGE_ID_PREFIX`
 * 逐字相同（两侧各自的测试钉住字面量；改一侧不改另一侧，远端窗口会静默失效、退回
 * 无限累积——那正是本 issue 修的东西）。形状 `wsx-turn:<runId>:<slot>`，远端按
 * `rsplit(":", 1)` 取前缀识别同一轮。runId 缺席（不经 execute-run 的调用方、测试）时
 * 一次 createRun 内用同一个随机 key，仍是合法前缀，下一轮照样能把它识别为"旧的"。
 */
export const TURN_MESSAGE_ID_PREFIX = "wsx-turn:";

export function turnMessageKey(runId: string | undefined): string {
  return runId !== undefined && runId !== "" ? runId : randomUUID();
}

export function turnMessageId(turnKey: string, slot: string): string {
  return `${TURN_MESSAGE_ID_PREFIX}${turnKey}:${slot}`;
}

export function deriveRemoteThreadId(chatThreadId: string): string {
  const hex = createHash("sha256").update(`workspacex:deep-agent:${chatThreadId}`).digest("hex");
  // RFC 4122 形状：版本位固定 4、变体位固定 8——格式合法即可，唯一性来自 sha256。
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

async function fetchWithTransportErrors(url: string, init: { method: string; body?: string; signal?: AbortSignal }): Promise<Response> {
  try {
    const scoped=subtaskCallSignal.getStore();
    const signal=scoped?(init.signal?AbortSignal.any([scoped,init.signal]):scoped):init.signal;
    return await fetch(url, { ...init, ...(signal?{signal}:{}), headers: { "content-type": "application/json" } });
  } catch {
    // Same redaction discipline as `DeepResearchModelProvider`'s identical helper: no host/
    // port detail leaves this process.
    throw new ModelCallError("MODEL_CALL_FAILED", "deep agent service transport failure");
  }
}

function sleep(ms: number): Promise<void> {
  const signal=subtaskCallSignal.getStore();
  if(!signal)return new Promise(resolve=>setTimeout(resolve,ms));
  return new Promise((resolve,reject)=>{
    if(signal.aborted){reject(signal.reason);return;}
    const abort=()=>{clearTimeout(timer);reject(signal.reason);};
    const timer=setTimeout(()=>{signal.removeEventListener('abort',abort);resolve();},ms);
    signal.addEventListener('abort',abort,{once:true});
  });
}

/**
 * 数字人能力（决策 B，见 `application/agent-run/capability-runtime-routing.ts`）：一个钉住
 * 具体模型（如 `qwen3.8-max`）的 run 经本运行时执行时，把那个模型 id 交给内核按次覆盖
 * （`configurable.model_id`，内核侧 `PinnedModelMiddleware`）。原生 deep-agent run 的
 * `modelId` 恒是路由标签 `"deep-agent"` ⇒ 不送，内核用自己的默认模型——与此前逐字相同。
 */
export function pinnedModelConfig(input: Pick<ModelCallInput, "modelId">): Record<string, string> {
  const id = input.modelId.trim();
  return id === "" || id === DEEP_AGENT_PROVIDER_NAME ? {} : { model_id: id };
}
