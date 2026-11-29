/**
 * `generateFollowUpSuggestions` —— UIUX gap #2（CopilotKit 对标清单）：
 * `chat-live-message-panel.tsx` 的 `computeFollowUpSuggestions` 此前是纯前端确定性
 * 规则（见该文件头注、issue #712），不是真实模型推荐。这里补上真实推理调用。
 *
 * ## 复用点：`trialRunAgent` 的最小形状，不是 `agent_runs` 整条状态机
 *
 * 与 `trial-run-agent.ts` 头注同一个判断：这次调用**不需要**写回某条 Chat 消息，
 * 不需要 `queued → running → succeeded` 那条状态机，只需要「读线程正文 → 拼一段
 * 简短 system prompt → 调一次 `ModelCallPort.complete`」。
 *
 * `agentId` 由调用方（前端 composer）传入，同 `acceptHumanMessage.in.agentId`
 * 一样的信任级别——是这条线程当前选中的 Agent，不是本用例自己去猜的。
 * `resolvePublished` 仍然会解析它，但**只用于存在性/授权校验**（agentId 必须是这个
 * org 里一个真的已发布的 Agent）——见下方「用哪个 provider 调用」。
 *
 * ## 用哪个 provider 调用：固定的 `deps.followUpModel`，不是被选中 Agent 的快照
 *
 * ⚠ 曾经直接把 `resolvePublished` 拿到的快照 `modelProvider`/`modelId` 转给
 * `ModelCallPort.complete`——这对 `ConfiguredModelProvider`（dashscope）没问题，但对
 * `deep-agent` provider 是一个可见 bug（deep-agent 线程追问建议仍是模板 的根因）：
 * `DeepAgentModelProvider` 会把这次调用的 `threadId` 当作真实 chat 线程 id，按 DA-04
 * 确定性派生并复用**同一个远端 LangGraph thread**，把这段「生成追问建议」的假对话
 * 追加进真实会话的持久化历史；且它的 `complete()` 是完整的「建 run → 轮询到终态」
 * 执行，天然比前端 8s 的等待预算慢，于是永远触发前端兜底模板。
 *
 * 修法：追问建议是「读最近几轮对话提两三句追问」的轻量元任务，不需要被选中 Agent 的
 * 推理/工具能力，固定走 `deps.followUpModel`（这个部署配置的标准单次补全 provider，
 * `readFollowUpSuggestionsModelConfig` 的唯一事实源），并且**不传 `threadId`**——
 * 同 `trial-run-agent.ts` 的既有先例（「A trial run has no thread」），避免任何一个
 * provider 把这次调用误当成要接续的真实会话。这仍然是一次真实模型调用，不是回退。
 *
 * ## 可见性
 *
 * 与 `summarizePersonaFromThread` 同一条判权路径：`resolveVisibility` 通过后才
 * `findMessages`，未通过一律 404（`ThreadNotVisibleError`，I-3：不存在与不可见
 * 用同一个出口）。
 *
 * ## 失败即优雅降级，不是本函数的责任
 *
 * 本函数对模型调用失败/解析失败一律抛 `FollowUpSuggestionsDependencyFailedError`
 * （503）。前端在这一失败上退回既有的确定性规则兜底——降级逻辑刻意留在前端
 * （`computeFollowUpSuggestions`），因为「没有真实建议时该说什么」是一个 UI 决定，
 * 不是这个用例该管的事。
 */
import { rethrowCreditConsumption } from "../billing/credit-consumption";
import type { OrgId } from "../../domain/org-id";
import { discloseDecided, isDisclosed } from "../security/permission-filter";
import type { ChatRepository } from "./ports";
import { resolveVisibility, type ResolveVisibilityDeps } from "./resolve-visibility";
import { ThreadNotVisibleError } from "./get-thread";
import type { PublishedAgentReader } from "./message-command-ports";
import type { ModelCallPort, ThreadHistoryMessage } from "../agent-run/ports";
import { ModelCallError } from "../agent-run/ports";

/** 依赖方（选定的 Agent 未发布 / 模型调用失败 / 回复解析不出任何建议）一律走这一档。 */
export class FollowUpSuggestionsDependencyFailedError extends Error {
  constructor(readonly detail: string) {
    super("FOLLOWUP_SUGGESTIONS_DEPENDENCY_FAILED");
    this.name = "FollowUpSuggestionsDependencyFailedError";
  }
}

/**
 * 追问建议固定使用的 provider/modelId——不是被选中 Agent 的快照。唯一实现是
 * `readFollowUpSuggestionsModelConfig`（`infrastructure/chat/followup-suggestions-
 * model-config.ts`），这里只声明接口形状（洋葱架构：应用层不反向 import 基础设施层），
 * 由调用方（controller）在组装 `GenerateFollowUpSuggestionsDeps` 时注入。见本文件头注
 * 「用哪个 provider 调用」一节。
 */
export interface FollowUpModelConfig {
  readonly provider: string;
  readonly modelId: string;
}

/** DI token for `FollowUpModelConfig`——composition root (`kernel.module.ts`) binds it
 * to `readFollowUpSuggestionsModelConfig()`'s result; the controller injects it by this
 * token instead of importing the infra reader directly (interface 层不得直接 import
 * infrastructure，见 `lint-arch-deps.mjs` 的 onion architecture 门控）。 */
export const FOLLOWUP_MODEL_CONFIG = Symbol("FollowUpModelConfig");

export interface GenerateFollowUpSuggestionsDeps extends ResolveVisibilityDeps {
  readonly chat: ChatRepository;
  readonly publishedAgents: PublishedAgentReader;
  readonly model: ModelCallPort;
  readonly followUpModel: FollowUpModelConfig;
  readonly log: (message: string, detail: Record<string, unknown>) => void;
}

export interface GenerateFollowUpSuggestionsInput {
  readonly userId: string;
  readonly orgId: OrgId;
  readonly threadId: string;
  /** 用来生成建议的 Agent——同 `acceptHumanMessage.in.agentId`，composer 当前选中的那个。 */
  readonly agentId: string;
}

export interface GenerateFollowUpSuggestionsResult {
  readonly suggestions: readonly string[];
}

/** 只取最近这么多轮进 prompt——追问建议不需要整条线程，且要控制 prompt 体积。 */
const HISTORY_TURN_LIMIT = 8;

/**
 * 导出只为 `scripts/loopback-model-provider.ts` 的取证分支——同 `RUN_SCRIPT_PROTOCOL_PROMPT`
 * 的既有先例（该文件头注：不新写第二份，从产品源码 import），loopback 靠这段文字**逐字匹配**
 * 系统 prompt 来识别「这是一次追问建议请求」，回显它在 history 里真的看到的对话正文——
 * 证明的是「这条 HTTP 调用真的带着线程正文」，不是伪造一条看起来对的回复。
 */
export const FOLLOWUP_SUGGESTIONS_SYSTEM_PROMPT =
  "你是一个对话助手的“追问建议”生成器。根据用户提供的最近对话内容，生成 2 到 3 条简短、" +
  "具体、与这段对话直接相关的追问问题——每条不超过 20 个汉字，站在用户角度提出（例如" +
  "“能否展开第二点？”而不是重复用户已经问过的话）。只输出一个 JSON 数组，数组元素是字符" +
  "串，不要输出任何数组之外的文字、不要用 markdown 代码块包裹。";

/**
 * 把模型回复解析成建议列表。模型偶尔不会老实只回 JSON（多余的说明文字、代码块围栏），
 * 所以先试着找出文本里第一个 `[...]` 片段再解析，而不是要求整段严格是 JSON——但
 * **不**做「按行猜」的宽松兜底：猜不出结构就是没有建议，交给上层判失败，而不是把模型
 * 说的某一行文字硬当成建议塞给用户（那会是编造，不是真实解析）。
 */
/** Schema handed to providers that enforce output shape (#3749 B1.4); parser accepts both forms. */
export const FOLLOWUP_SUGGESTIONS_RESPONSE_SCHEMA = {
  name: "followup_suggestions",
  schema: {
    type: "object",
    properties: { suggestions: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 3 } },
    required: ["suggestions"],
    additionalProperties: false,
  },
} as const;

export function parseFollowUpSuggestions(text: string): readonly string[] {
  let parsed: unknown;
  // constrained decoding returns the object form; free text returns a bare array somewhere in it
  const obj = text.indexOf("{"), arr = text.indexOf("[");
  if (obj !== -1 && (arr === -1 || obj < arr)) {
    try { const o = JSON.parse(text.slice(obj, text.lastIndexOf("}") + 1)) as { suggestions?: unknown }; parsed = o.suggestions; } catch { parsed = undefined; }
  }
  if (!Array.isArray(parsed)) {
    const start = text.indexOf("[");
    const end = text.lastIndexOf("]");
    if (start === -1 || end === -1 || end < start) return [];
    try {
      parsed = JSON.parse(text.slice(start, end + 1));
    } catch {
      return [];
    }
  }
  if (!Array.isArray(parsed)) return [];
  const suggestions = parsed
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
  return suggestions.slice(0, 3);
}

export async function generateFollowUpSuggestions(
  deps: GenerateFollowUpSuggestionsDeps,
  input: GenerateFollowUpSuggestionsInput,
): Promise<GenerateFollowUpSuggestionsResult> {
  const facts = await deps.chat.findThreadFacts(input.orgId, input.threadId);
  if (facts === null) throw new ThreadNotVisibleError();
  const outcome = await resolveVisibility(deps, {
    userId: input.userId,
    orgId: input.orgId,
    projectId: facts.projectId,
    threadId: input.threadId,
  });
  if (outcome.kind !== "allow") throw new ThreadNotVisibleError();

  const guarded = await deps.chat.findMessages(input.orgId, input.threadId);
  if (guarded === null) throw new ThreadNotVisibleError();
  const disclosed = discloseDecided(guarded, outcome.base);
  if (!isDisclosed(disclosed)) throw new ThreadNotVisibleError();

  const ordered = [...disclosed.payload].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const recent = ordered.slice(-HISTORY_TURN_LIMIT);
  const history: ThreadHistoryMessage[] = recent.map((message) => ({
    role: message.authorKind === "human" ? "user" : "assistant",
    content: message.body,
  }));

  // 存在性/授权校验：agentId 必须是这个 org 里一个真的已发布的 Agent。
  // 快照的 modelProvider/modelId **不**转给下面的 complete()——见本文件头注
  // 「用哪个 provider 调用」：追问建议固定走 deps.followUpModel。
  const snapshot = await deps.publishedAgents.resolvePublished(input.orgId, input.agentId);
  if (snapshot === null) {
    throw new FollowUpSuggestionsDependencyFailedError("agent has no published version");
  }

  let completion: { readonly text: string };
  try {
    completion = await deps.model.complete({
      modelProvider: deps.followUpModel.provider,
      modelId: deps.followUpModel.modelId,
      // ⚠ 不传 input.threadId：同 trial-run-agent.ts 的先例（「A trial run has no
      // thread」）。传真实 chat threadId 会让 DeepAgentModelProvider 把这次「生成
      // 追问建议」的调用误当成要接续的真实会话（DA-04 的确定性 thread 派生+复用），
      // 把假的 system/user turn 写进真实会话的持久化历史——这里是独立的一次性调用。
      system: FOLLOWUP_SUGGESTIONS_SYSTEM_PROMPT,
      user: "请基于以上对话生成追问建议。只输出 JSON 数组。",
      history,
      responseSchema: FOLLOWUP_SUGGESTIONS_RESPONSE_SCHEMA,
      preventPersonalCreditFallback: true,
    });
  } catch (e) {
    // Admission failures retain their authoritative payer and HTTP recovery code.
    // Do not disguise a credit refusal as an unavailable model.
    rethrowCreditConsumption(e);
    const detail = e instanceof ModelCallError ? e.detail : "unexpected model call failure";
    deps.log("followup suggestions model call failed", {
      threadId: input.threadId,
      agentId: input.agentId,
      modelProvider: deps.followUpModel.provider,
      modelId: deps.followUpModel.modelId,
      code: e instanceof ModelCallError ? e.code : "MODEL_CALL_FAILED",
      detail,
    });
    throw new FollowUpSuggestionsDependencyFailedError(detail);
  }

  const suggestions = parseFollowUpSuggestions(completion.text);
  if (suggestions.length === 0) {
    deps.log("followup suggestions model reply unparseable", {
      threadId: input.threadId,
      agentId: input.agentId,
    });
    throw new FollowUpSuggestionsDependencyFailedError("model reply carried no parseable suggestions");
  }

  return { suggestions };
}
