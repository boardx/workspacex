/**
 * `generateFollowUpSuggestions` -- UIUX gap #2 (CopilotKit benchmark checklist):
 * `computeFollowUpSuggestions` in `chat-live-message-panel.tsx` was previously a pure frontend deterministic rule
 * (see its header and issue #712), not real model recommendations. This adds the real inference call.
 *
 * ## Reuse pattern: minimal shape of `trialRunAgent`, not the full `agent_runs` state machine
 *
 * Same judgment as `trial-run-agent.ts` header: this call does **not** need to write back a Chat message or go through
 * the `queued -> running -> succeeded` state machine; it only needs "read thread content -> build a brief system prompt ->
 * call `ModelCallPort.complete` once".
 *
 * `agentId` is passed by the caller (frontend composer) with the same trust level as `acceptHumanMessage.in.agentId` --
 * the currently selected Agent for this thread, not guessed by this use case.
 * `resolvePublished` still resolves it, **solely for existence/authorization verification** (`agentId` must be a real
 * published Agent in this org) -- see "Which provider to call" below.
 *
 * ## Which provider to call: fixed `deps.followUpModel`, not the selected Agent's snapshot
 *
 * ⚠ Previously, the resolved snapshot's `modelProvider`/`modelId` was forwarded directly to `ModelCallPort.complete` --
 *   fine for `ConfiguredModelProvider` (dashscope), but a visible bug for `deep-agent` (root cause of deep-agent
 *   follow-up suggestions falling back to templates): `DeepAgentModelProvider` treats the call's `threadId` as a real
 *   chat thread ID, deterministically deriving and reusing the **same remote LangGraph thread** per DA-04 and appending
 *   this synthetic "generate follow-up suggestions" turn into the real conversation's persisted history; furthermore,
 *   its `complete()` runs a full "create run -> poll to terminal state" cycle, inherently slower than the frontend's 8s
 *   wait budget and therefore always triggering the frontend fallback template.
 *
 * Fix: follow-up suggestions are a lightweight meta-task ("read recent turns and propose 2-3 follow-ups") that does not
 * need the selected Agent's reasoning/tool capabilities. Always route through `deps.followUpModel` (this deployment's
 * standard single-completion provider, single source in `readFollowUpSuggestionsModelConfig`), and **omit `threadId`** --
 * following `trial-run-agent.ts` precedent ("A trial run has no thread") so no provider mistakes this call for a real
 * conversation to continue. This is still a real model call, not a fallback.
 *
 * ## Visibility
 *
 * Same authorization path as `summarizePersonaFromThread`: `findMessages` runs only after `resolveVisibility` succeeds;
 * failures always return 404 (`ThreadNotVisibleError`, I-3: nonexistent and invisible share one exit).
 *
 * ## Graceful degradation on failure is not this function's responsibility
 *
 * On model call or parse failure, this function always throws `FollowUpSuggestionsDependencyFailedError` (503).
 * The frontend falls back to its existing deterministic rules on this error -- degradation logic intentionally lives
 * on the frontend (`computeFollowUpSuggestions`) because "what to show when real suggestions are unavailable" is a UI decision.
 */
import type { OrgId } from "../../domain/org-id";
import { discloseDecided, isDisclosed } from "../security/permission-filter";
import type { ChatRepository } from "./ports";
import { resolveVisibility, type ResolveVisibilityDeps } from "./resolve-visibility";
import { ThreadNotVisibleError } from "./get-thread";
import type { PublishedAgentReader } from "./message-command-ports";
import type { ModelCallPort, ThreadHistoryMessage } from "../agent-run/ports";
import { ModelCallError } from "../agent-run/ports";

/** All dependency failures (selected Agent unpublished / model call failed / no suggestions parsed from reply) map here. */
export class FollowUpSuggestionsDependencyFailedError extends Error {
  constructor(readonly detail: string) {
    super("FOLLOWUP_SUGGESTIONS_DEPENDENCY_FAILED");
    this.name = "FollowUpSuggestionsDependencyFailedError";
  }
}

/**
 * Fixed provider/modelId used for follow-up suggestions -- not the selected Agent's snapshot. The sole implementation
 * is `readFollowUpSuggestionsModelConfig` (`infrastructure/chat/followup-suggestions-model-config.ts`). Only the interface
 * shape is declared here (onion architecture: application layer never imports infrastructure), and the caller (controller)
 * injects it when assembling `GenerateFollowUpSuggestionsDeps`. See "Which provider to call" in the file header.
 */
export interface FollowUpModelConfig {
  readonly provider: string;
  readonly modelId: string;
}

/** DI token for `FollowUpModelConfig` -- composition root (`kernel.module.ts`) binds it
 * to `readFollowUpSuggestionsModelConfig()`'s result; the controller injects it by this
 * token instead of importing the infra reader directly (interface layer must not directly import
 * infrastructure; see `lint-arch-deps.mjs` onion architecture gate). */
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
  /** Agent used for generating suggestions -- same as `acceptHumanMessage.in.agentId`, the one currently selected in the composer. */
  readonly agentId: string;
}

export interface GenerateFollowUpSuggestionsResult {
  readonly suggestions: readonly string[];
}

/** Only include this many recent turns in the prompt -- follow-up suggestions do not need the full thread, and prompt size must stay bounded. */
const HISTORY_TURN_LIMIT = 8;

/**
 * Exported solely for `scripts/loopback-model-provider.ts`'s evidence branch -- following `RUN_SCRIPT_PROTOCOL_PROMPT`
 * precedent (header: do not duplicate; import from product source). Loopback matches this system prompt **verbatim**
 * to recognize a follow-up suggestion request and echoes back the actual conversation content it received in history --
 * proving that this HTTP call really carries thread content rather than fabricating a plausible reply.
 */
export const FOLLOWUP_SUGGESTIONS_SYSTEM_PROMPT =
  "你是一个对话助手的“追问建议”生成器。根据用户提供的最近对话内容，生成 2 到 3 条简短、" +
  "具体、与这段对话直接相关的追问问题——每条不超过 20 个汉字，站在用户角度提出（例如" +
  "“能否展开第二点？”而不是重复用户已经问过的话）。只输出一个 JSON 数组，数组元素是字符" +
  "串，不要输出任何数组之外的文字、不要用 markdown 代码块包裹。";

/**
 * Parse the model reply into a list of suggestions. Models occasionally wrap JSON in extra commentary or code fences,
 * so we first locate the first `[...]` slice before parsing rather than requiring the entire output to be strict JSON --
 * but we do **not** fall back to loose line-by-line guessing: if no valid structure is found, yield no suggestions and
 * let the caller treat it as failure rather than fabricating a suggestion from an arbitrary line of model text.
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

  // Existence/authorization check: `agentId` must be a real published Agent in this org.
  // The snapshot's `modelProvider`/`modelId` are **not** passed to `complete()` below -- see the file header
  // section "Which provider to call": follow-up suggestions always use `deps.followUpModel`.
  const snapshot = await deps.publishedAgents.resolvePublished(input.orgId, input.agentId, input.userId);
  if (snapshot === null) {
    throw new FollowUpSuggestionsDependencyFailedError("agent has no published version");
  }

  let completion: { readonly text: string };
  try {
    completion = await deps.model.complete({
      modelProvider: deps.followUpModel.provider,
      modelId: deps.followUpModel.modelId,
      // ⚠ Omit `input.threadId`: same precedent as `trial-run-agent.ts` ("A trial run has no
      // thread"). Passing a real chat `threadId` causes `DeepAgentModelProvider` to treat this
      // follow-up suggestion call as a continuation of the real session (DA-04 deterministic thread derivation + reuse),
      // writing synthetic system/user turns into the real conversation's persisted history -- this is an independent one-off call.
      system: FOLLOWUP_SUGGESTIONS_SYSTEM_PROMPT,
      user: "请基于以上对话生成追问建议。只输出 JSON 数组。",
      history,
      responseSchema: FOLLOWUP_SUGGESTIONS_RESPONSE_SCHEMA,
      preventPersonalCreditFallback: true,
    });
  } catch (e) {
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
