/**
 * `generateThreadTitle` -- thread auto-naming layered with model summarization.
 *
 * ## Why added now: `thread-title.ts`'s header already left the seam
 *
 * `deriveThreadTitle` (domain pure function, `domain/chat/thread-title.ts`) already documented
 * in its header: if a model is layered later, the call site simply tries the model first and
 * falls back to that function on failure, without duplicating truncation rules. This file is the
 * "try model first" half; `deriveThreadTitle` is untouched and remains the sole fallback (sharing
 * the same whitespace-folding / codepoint-truncation discipline via `clampModelGeneratedTitle`
 * exported from that same file).
 *
 * ## Costs known and accepted by humans (2026-08-27 ruling: accept costs, mitigate ② with optimistic placeholder)
 *
 * Mitigations for each of the three "don't use a model" reasons listed in `thread-title.ts`'s header:
 *   ① Fallback path remains `deriveThreadTitle` truncation -- any failure here never throws,
 *      returning `null` so the caller falls back to the domain function; a failed title never
 *      breaks a send-message request.
 *   ② "Title mutates on its own": `acceptHumanMessage` is a synchronous chain (see
 *      `autoTitleFromFirstMessage` in `message-roundtrip.ts`), so the title settles to either the
 *      model version or the truncated version before the request returns -- the first title the
 *      user sees after sending is the final one, avoiding a "New Chat → jumps to another name
 *      seconds later" flicker, at the cost of at most `THREAD_TITLE_TIMEOUT_MS` on this request
 *      (far shorter than the real model inference the user is already waiting on).
 *   ③ Nondeterministic model output -- acceptance/tests can only assert "title is non-empty and
 *      not equal to default" (weak assertion), while verbatim determinism remains pinned to the
 *      `deriveThreadTitle` pure function path.
 *
 * ## Always uses `deps.titleModel`, not the selected Agent's snapshot
 *
 * Following `generate-followup-suggestions.ts` (see "which provider to call" in its header):
 * this is a lightweight meta-task ("name the thread from the first message") that does not need
 * the selected Agent's reasoning/tool capabilities. It always uses this deployment's standard
 * single-shot completion provider (`readThreadTitleModelConfig`, single source of truth in
 * `infrastructure/chat/thread-title-model-config.ts`), and **omits `threadId`** -- preventing
 * `DeepAgentModelProvider` from mistaking this call for a real conversation continuation
 * (DA-04 deterministic thread derivation + idempotent reuse) and polluting the real thread's
 * persisted history with fake system/user turns.
 *
 * ## Hard timeout: application layer wraps its own `Promise.race`
 *
 * Naming uses an independent short timeout, aborting the local transport on expiry and preserving
 * the existing title fallback path.
 */
import type { ModelCallPort } from "../agent-run/ports";
import { ModelCallError } from "../agent-run/ports";
import { clampModelGeneratedTitle } from "../../domain/chat/thread-title";
import { EVIDENCE_TOTAL_MAX } from "../../domain/chat/thread-title-algorithm";

/**
 * Fixed provider/modelId used for auto-titling -- not the selected Agent's snapshot. The sole
 * implementation is `readThreadTitleModelConfig` (`infrastructure/chat/thread-title-model-config.ts`);
 * only the interface shape is declared here (onion architecture: application layer never imports
 * infrastructure), injected by the caller (controller) when assembling `GenerateThreadTitleDeps`.
 */
export interface ThreadTitleModelConfig {
  readonly provider: string;
  readonly modelId: string;
}

/** DI token for `ThreadTitleModelConfig` -- bound in the composition root (`kernel.module.ts`) to
 * the result of `readThreadTitleModelConfig()`; controllers inject via this token rather than
 * importing the infra reader directly (interface layer must not import infrastructure; see
 * `lint-arch-deps.mjs` onion-architecture gate). */
export const THREAD_TITLE_MODEL_CONFIG = Symbol("ThreadTitleModelConfig");

export interface GenerateThreadTitleDeps {
  readonly model: ModelCallPort;
  readonly titleModel: ThreadTitleModelConfig;
  readonly log: (message: string, detail: Record<string, unknown>) => void;
}

/** Hard timeout. Lightweight meta-task -- decorative naming must not stall the user-visible
 *  send-message action (see "Hard timeout" in this file's header). */
export const THREAD_TITLE_TIMEOUT_MS = 3_000;

/**
 * Exported solely for potential loopback evidence branches (same precedent as
 * `FOLLOWUP_SUGGESTIONS_SYSTEM_PROMPT`) -- real product behavior does not depend on this;
 * it simply allows script-level verification to match verbatim that this call carried the
 * actual first message body.
 */
export const THREAD_TITLE_SYSTEM_PROMPT =
  "你是一个对话系统的标题生成器。根据用户的第一条消息，生成一个简短的对话标题，" +
  "中文标题控制在 6 到 12 个字，其它语言控制在 3 到 6 个词，并使用用户的语言。" +
  "如果输入是口语转录或长文，提炼其中的核心议题和任务，忽略寒暄、口头禅和无关开场。" +
  "只输出标题本身这一行文字，不要加引号、句号、markdown 标记或任何解释性文字。";

/**
 * 2026-09-16 session-level title (see `domain/chat/thread-title-algorithm.ts` header): from
 * stage 2 onward, the input is no longer a single message, but a **role-prefixed multi-line
 * summary** built by `buildTitleEvidence`. Reusing the first-message prompt would cause models
 * to copy prefixes like "User: .../Assistant: ..." into the title, so this prompt explicitly
 * describes the input format and states to **focus on what the user is doing** -- assistant
 * replies are only for disambiguation, not the subject to summarize (otherwise long threads
 * end up titled "Assistant explained X").
 */
export const THREAD_TITLE_SESSION_SYSTEM_PROMPT =
  "你是一个对话系统的标题生成器。下面是一次对话的摘要片段，每行以「用户：」或「助手：」" +
  "开头，按时间顺序排列。请概括**用户在这次对话里要做的那件事**，生成一个简短的对话标题，" +
  "6 到 12 个汉字以内（或等效长度的其它语言字符）。以用户的诉求为准，助手的回复只用于" +
  "消除歧义，不要概括助手说了什么，也不要把「用户：」「助手：」这样的前缀写进标题。" +
  "只输出标题本身这一行文字，不要加引号、句号、markdown 标记或任何解释性文字。";

/**
 * @returns Model-generated title after folding/truncation; returns `null` if the model is
 *          unavailable, times out, or returns empty (callers fall back to `deriveThreadTitle(firstMessageText)`).
 */
export async function generateThreadTitle(
  deps: GenerateThreadTitleDeps,
  input: {
    /** Input material for the model. Stage 1 is the raw first user message; stage 2+ is the `buildTitleEvidence` summary. */
    readonly evidence: string;
    /** Ladder stage (`TITLE_REFRESH_LADDER`). Used only to choose the system prompt, not included in user content. */
    readonly stage: number;
  },
): Promise<string | null> {
  if (deps.titleModel.provider === "") return null;
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let completion: { readonly text: string };
  try {
    completion = await Promise.race([
      deps.model.complete({
        modelProvider: deps.titleModel.provider,
        modelId: deps.titleModel.modelId,
        // ⚠ Omit threadId: same precedent as generate-followup-suggestions.ts, preventing
        // DeepAgentModelProvider from mistaking this title-generation call for a real conversation continuation.
        system: input.stage <= 1
          ? THREAD_TITLE_SYSTEM_PROMPT
          : THREAD_TITLE_SESSION_SYSTEM_PROMPT,
        user: input.stage <= 1 ? firstMessageEvidence(input.evidence) : input.evidence,
        thinkingMode: "off",
        outputTokenLimit: 64,
        signal: controller.signal,
      }),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(new Error("thread title model call timed out"));
          controller.abort();
        }, THREAD_TITLE_TIMEOUT_MS);
      }),
    ]);
  } catch (e) {
    const detail = e instanceof ModelCallError
      ? e.detail
      : e instanceof Error ? e.message : "unexpected model call failure";
    deps.log("thread title model call failed", {
      modelProvider: deps.titleModel.provider,
      modelId: deps.titleModel.modelId,
      code: e instanceof ModelCallError ? e.code : "MODEL_CALL_FAILED",
      detail,
    });
    return null;
  } finally {
    clearTimeout(timer);
  }

  return clampModelGeneratedTitle(completion.text);
}


/** Retain topics that appear after a long transcript's opening remarks. */
function firstMessageEvidence(text: string): string {
  const points = Array.from(text.replace(/\s+/gu, " ").trim());
  if (points.length <= EVIDENCE_TOTAL_MAX) return points.join("");
  const separator = "\n…\n";
  const segmentLength = Math.floor((EVIDENCE_TOTAL_MAX - 2 * separator.length) / 3);
  const middle = Math.floor((points.length - segmentLength) / 2);
  return [
    points.slice(0, segmentLength),
    points.slice(middle, middle + segmentLength),
    points.slice(-segmentLength),
  ].map((segment) => segment.join("")).join(separator);
}
