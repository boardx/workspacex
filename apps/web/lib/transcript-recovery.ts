import { ApiError } from "./api-client";
import { readPersonalTranscription } from "./live-personal-transcriptions";

// One deadline for the whole read, including retries and response body parsing.
const READ_BUDGET_MS = 8_000;

export async function readTranscriptForRecovery(
  sessionId: string,
  token: string | null,
  parent: AbortSignal,
  mode: "reconnect" | "completed",
) {
  parent.throwIfAborted();
  const request = new AbortController();
  const cancel = () => request.abort();
  parent.addEventListener("abort", cancel, { once: true });
  const timeout = setTimeout(() => request.abort(new Error("CONNECTION_FAILED")), READ_BUDGET_MS);
  const { signal } = request;
  const aborted = new Promise<never>((_, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  });
  let backoff: ReturnType<typeof setTimeout> | undefined;
  try {
    for (let attempt = 0; ; attempt++) {
      signal.throwIfAborted();
      try {
        return await Promise.race([readPersonalTranscription(sessionId, token, signal), aborted]);
      } catch (error) {
        signal.throwIfAborted();
        // Reconnect already owns a retry budget. Never multiply its attempts.
        const permanent = error instanceof ApiError && error.status < 500 && ![408, 429].includes(error.status);
        if (mode === "reconnect" || permanent || attempt >= 2) throw error;
        await Promise.race([
          new Promise<void>(resolve => { backoff = setTimeout(resolve, 250 * (attempt + 1)); }),
          aborted,
        ]);
      }
    }
  } finally {
    clearTimeout(timeout);
    clearTimeout(backoff);
    parent.removeEventListener("abort", cancel);
  }
}
