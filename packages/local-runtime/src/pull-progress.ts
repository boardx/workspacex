/**
 * Surface model pull progress — the longest wait on first startup must not be a frozen screen.
 *
 * User test 2026-09-22: first startup sat on "checking local models" for 7 minutes with nothing
 * changing on screen; the user asked "is this normal?". The root cause of that run (pulling an
 * unused 2.6 GB model) was fixed, but **pulling still takes several minutes** — a fresh install
 * must download a 3+ GB chat model. A decent app tells you how far along it is.
 *
 * `ollama pull` CLI output is terminal-oriented (CR overwrites), making it fragile to parse;
 * `POST /api/pull` streams NDJSON meant for programs: `{status, digest?, total?, completed?}`.
 */

export interface PullProgress {
  readonly status: string;
  readonly completedBytes: number | null;
  readonly totalBytes: number | null;
}

/** Parse one NDJSON line into progress; returns null for unrecognized lines (Ollama emits status-only lines). */
export function parsePullLine(line: string): PullProgress | null {
  const t = line.trim();
  if (t === "") return null;
  let v: unknown;
  try {
    v = JSON.parse(t);
  } catch {
    return null;
  }
  if (v === null || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if (typeof o.error === "string") throw new Error(o.error);
  if (typeof o.status !== "string") return null;
  const num = (x: unknown): number | null =>
    typeof x === "number" && Number.isFinite(x) && x >= 0 ? x : null;
  return { status: o.status, completedBytes: num(o.completed), totalBytes: num(o.total) };
}

const GB = 1024 ** 3;

/**
 * Format a progress line. **Never fabricate a percentage without a total** — Ollama omits `total`
 * during the manifest phase; saying "0%" then is false, while reporting the status is honest.
 */
export function describePull(model: string, p: PullProgress): string {
  if (p.totalBytes !== null && p.totalBytes > 0 && p.completedBytes !== null) {
    const pct = Math.min(100, Math.floor((p.completedBytes / p.totalBytes) * 100));
    return `[ollama] 拉取 ${model} ${pct}%（${(p.completedBytes / GB).toFixed(1)}/${(p.totalBytes / GB).toFixed(1)} GB）`;
  }
  return `[ollama] 拉取 ${model}：${p.status}`;
}

/** Minimum interval between progress log lines: logs are for humans, and dozens of lines/sec is noise. */
export const PULL_LOG_INTERVAL_MS = 1500;

/** Whether to log this update: content changed and interval elapsed (or first line). */
export function shouldLogPull(
  prev: { readonly text: string; readonly at: number } | null,
  text: string,
  now: number,
  intervalMs: number = PULL_LOG_INTERVAL_MS,
): boolean {
  if (prev === null) return true;
  if (prev.text === text) return false;
  return now - prev.at >= intervalMs;
}

/**
 * Stream a model pull via `POST /api/pull`, forwarding throttled progress to `log`.
 * Returns whether the pull succeeded; on failure includes the last status for callers to report.
 */
export async function pullModelWithProgress(
  ollamaUrl: string,
  model: string,
  log: (line: string) => void,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true } | { ok: false; detail: string }> {
  let res: Response;
  try {
    res = await fetchImpl(`${ollamaUrl}/api/pull`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model, stream: true }),
    });
  } catch (e) {
    return { ok: false, detail: e instanceof Error ? e.message : String(e) };
  }
  if (!res.ok || res.body === null) return { ok: false, detail: `HTTP ${res.status}` };

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  let last: { text: string; at: number } | null = null;
  let lastStatus = "";
  let pending: string | null = null;   // Last throttled line, flushed at the end
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const lines = buf.split("\n");
      buf = lines.pop() ?? "";
      for (const line of lines) {
        const p = parsePullLine(line);
        if (p === null) continue;
        lastStatus = p.status;
        const text = describePull(model, p);
        const now = Date.now();
        if (shouldLogPull(last, text, now)) {
          log(text);
          last = { text, at: now };
          pending = null;
        } else if (p.status !== "success" && (last === null || last.text !== text)) {
          // Do not drop the last throttled line: it may be the final progress before completion,
          // and dropping it leaves a stale percentage in the log.
          // Exclude `success` from `pending`, otherwise it overwrites the final "100% (3.1/3.1 GB)"
          // line with a bare "...: success".
          pending = text;
        }
      }
    }
  } catch (e) {
    return { ok: false, detail: e instanceof Error ? e.message : String(e) };
  }
  // Ollama ends a successful pull with status: "success". Missing it means incomplete.
  if (lastStatus !== "success") {
    if (pending !== null) log(pending);
    return { ok: false, detail: lastStatus || "流意外结束" };
  }
  if (pending !== null) log(pending);
  log(`[ollama] 拉取 ${model} 完成`);
  return { ok: true };
}
