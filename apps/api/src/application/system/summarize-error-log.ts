/**
 * `summarizeErrorLog` (2026-09-02, human request) -- Turns raw fields of a system exception (`msg` +
 * redacted `detail`) into a one-line title + human-engineer explanation, so the admin "Feedback & Iteration →
 * System Errors" page renders actionable cards readable like feedback items.
 *
 * ## Same skeleton as `structure-feedback-draft.ts`
 *
 * Always uses the injected `summaryModel` config (not the selected agent's snapshot -- this is a meta-task);
 * hard timeout via `Promise.race`; loose JSON extraction for model output (which may include prose/code fences).
 * **Difference** from feedback structuring: a structuring failure leaves the user clicking with no response,
 * so it throws for the controller to map to 503; here the caller (`PgErrorLogWriter`) is a fire-and-forget
 * background task where failure simply leaves `aiTitle`/`aiSummary` as `null` without a dedicated error class.
 *
 * ## Why raw unredacted fields are never fed (both `msg` and `detail`, updated 2026-09-03)
 *
 * Callers must pass `msg` (`redactErrorMessage`) and `detail` (`redactErrorDetail`) **already redacted
 * via `error-log.port.ts`** -- connection strings, tokens, and JWTs in errors must not gain a new leak path
 * just because a model summarizes them. Independent review finding #2 (2026-09-03): the initial version only
 * redacted `detail` and passed `msg` verbatim -- `SystemErrorLogController.report()` puts the first 200 chars
 * of client-reported text in `msg`, which may also contain secrets. Redaction is not repeated here because
 * `error-log.port.ts` is the single source of truth; this function assumes the caller already redacted.
 */
import type { ModelCallPort } from "../agent-run/ports";
import { ModelCallError } from "../agent-run/ports";

/** Follows `FeedbackStructureModelConfig` precedent -- interface declared here; sole implementation
 *  (`infrastructure/logging/error-log-summary-model-config.ts`) is injected by the composition root. */
export interface ErrorLogSummaryModelConfig {
  readonly provider: string;
  readonly modelId: string;
}

export const ERROR_LOG_SUMMARY_MODEL_CONFIG = Symbol("ErrorLogSummaryModelConfig");

export interface SummarizeErrorLogDeps {
  readonly model: ModelCallPort;
  readonly summaryModel: ErrorLogSummaryModelConfig;
  readonly log: (message: string, detail: Record<string, unknown>) => void;
}

export interface SummarizeErrorLogInput {
  /** Already redacted (`redactErrorMessage`) -- see header "Why raw unredacted fields are never fed". */
  readonly redactedMsg: string;
  /** Already redacted (`redactErrorDetail`) -- same as above. */
  readonly redactedDetail: unknown;
}

export interface SummarizeErrorLogResult {
  readonly title: string;
  readonly summary: string;
}

export const SUMMARIZE_ERROR_LOG_TIMEOUT_MS = 30_000;

const SYSTEM_PROMPT =
  "你是一个后端异常分析助手。你会收到一条系统捕获的异常（可能来自服务端未处理异常，" +
  "也可能来自前端上报），包含一句简短消息与一个已脱敏的详情对象（可能有 name/message/" +
  "stack，也可能是前端上报带的 url/userAgent 等）。请给运维/工程师写一段简短的中文" +
  "研判：这大概是什么问题、可能出在哪里、建议先查什么。只输出一个 JSON 对象，不要任何" +
  "解释性文字、不要 markdown 代码块标记。JSON 形如：" +
  '{"title":"不超过60字的简短标题，概括这是哪一类问题","summary":"2-4句话的研判，' +
  '面向要决定怎么处理这条异常的人，不要逐字复述 stack"}。' +
  "看不出具体原因时如实说「看不出明确原因，需要结合 traceId 查更多上下文」，不要编造。";

/** Follows `structure-feedback-draft.ts` precedent: models occasionally wrap JSON in explanatory text. */
function extractJsonObject(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) throw new Error("no JSON object found in model output");
  return JSON.parse(text.slice(start, end + 1));
}

function clamp(text: string, max: number): string {
  return text.length > max ? text.slice(0, max) : text;
}

export async function summarizeErrorLog(
  deps: SummarizeErrorLogDeps,
  input: SummarizeErrorLogInput,
): Promise<SummarizeErrorLogResult | null> {
  const user = JSON.stringify({ msg: input.redactedMsg, detail: input.redactedDetail });

  // ⚠ Independent review finding #4 (2026-09-03): if the `setTimeout` handle is not cleared via `clearTimeout`
  // when the model wins the race, timers stay pending for 30s before firing and being GC'd -- a sizable leak
  // of dangling handles under high concurrency. Keep the handle and unconditionally clear it in `finally`
  // (safe no-op whether the model or timeout won). **Not done here**: actually aborting the in-flight model
  // request itself -- `ModelCallPort.complete` currently has no `signal`/abort parameter (a shared limitation
  // across `generate-thread-title.ts`, `structure-feedback-draft.ts`, and `generate-followup-suggestions.ts`,
  // not unique to this file). Adding abort support requires changing the port interface and every provider
  // implementation -- a much larger change tracked as a separate issue rather than bundled here.
  let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
  let completion: { readonly text: string };
  try {
    completion = await Promise.race([
      deps.model.complete({
        modelProvider: deps.summaryModel.provider,
        modelId: deps.summaryModel.modelId,
        // ⚠ Omit `threadId` -- follows `generate-thread-title.ts` / `structure-feedback-draft.ts`
        // precedent so this is not treated as a real conversation to continue.
        system: SYSTEM_PROMPT,
        user,
        outputTokenLimit: 512,
      }),
      new Promise<never>((_resolve, reject) => {
        timeoutHandle = setTimeout(() => reject(new Error("error log summarization timed out")), SUMMARIZE_ERROR_LOG_TIMEOUT_MS);
      }),
    ]);
  } catch (e) {
    deps.log("error log summarization: model call failed (best-effort, ai_title/ai_summary stay null)", {
      modelProvider: deps.summaryModel.provider,
      modelId: deps.summaryModel.modelId,
      code: e instanceof ModelCallError ? e.code : "MODEL_CALL_FAILED",
      detail: e instanceof ModelCallError ? e.detail : e instanceof Error ? e.message : "unexpected model call failure",
    });
    return null;
  } finally {
    // Model won: handle has not fired yet, clear it to avoid hanging for 30s. Timeout won: handle already fired,
    // and `clearTimeout` on a fired handle is a safe no-op -- both paths go through here without branching.
    if (timeoutHandle !== undefined) clearTimeout(timeoutHandle);
  }

  let parsed: unknown;
  try {
    parsed = extractJsonObject(completion.text);
  } catch (e) {
    deps.log("error log summarization: model output was not parseable JSON (best-effort, stays null)", {
      detail: e instanceof Error ? e.message : "unparseable model output",
    });
    return null;
  }

  const obj = parsed as Record<string, unknown>;
  const title = typeof obj.title === "string" && obj.title.trim() !== "" ? obj.title.trim() : null;
  const summary = typeof obj.summary === "string" && obj.summary.trim() !== "" ? obj.summary.trim() : null;
  if (title === null || summary === null) {
    deps.log("error log summarization: model output missing title/summary (best-effort, stays null)", {});
    return null;
  }

  return { title: clamp(title, 200), summary: clamp(summary, 2_000) };
}
