/**
 * "Model is in the list" and "model can actually respond" are two different things.
 *
 * `up()` previously only checked whether the tag appeared in Ollama's `/api/tags`. Many failures
 * slip past that check, and all of them **only surface when the user sends their first message**:
 *
 *   · Weights download interrupted mid-way: tag exists, files are incomplete;
 *   · Insufficient VRAM/RAM: loading fails immediately;
 *   · Tag matches, but the OpenAI-compatible endpoint expects a different ID (`qwen3.5:4b` vs `qwen3.5:4b-q4_K_M`);
 *   · The user's own `ollama serve` was reused, pointing at a different models directory.
 *
 * All of these look like "chat box spins then throws a generic error" — giving the user zero
 * actionable information when startup had the chance to say what was wrong. So on startup we send
 * a **minimal real request**: a 1-token completion and one embedding call.
 *
 * ⚠ Failure does **not** abort startup. WorkspaceX Local is still useful without a model (canvas,
 *   templates, docs, existing data). Aborting startup would escalate "missing capability" into
 *   "app won't open".
 * ⚠ Timeout is generous (cold-loading multi-GB weights into memory), but still bounded so a hung
 *   endpoint never stalls the startup screen indefinitely.
 */
export interface ModelProbeResult {
  readonly ok: boolean;
  /** Actionable sentence on failure; null on success. */
  readonly detail: string | null;
  /** Real round-trip latency written to startup logs — the first impression of the local model. */
  readonly elapsedMs: number;
}

export interface ProbeOptions {
  readonly baseUrl: string;
  readonly apiKey: string;
  readonly model: string;
  readonly timeoutMs?: number;
  readonly fetchImpl?: typeof fetch;
}

const DEFAULT_TIMEOUT_MS = 120_000;

/** Single-token completion. Passing this proves the chat model path works end-to-end. */
export async function probeChatModel(opts: ProbeOptions): Promise<ModelProbeResult> {
  return probe(opts, "/chat/completions", {
    model: opts.model,
    messages: [{ role: "user", content: "hi" }],
    max_tokens: 1,
    stream: false,
  });
}

/** Single embedding call. Retrieval/memory uses a separate model and cannot be proven by chat alone. */
export async function probeEmbeddingModel(opts: ProbeOptions): Promise<ModelProbeResult> {
  return probe(opts, "/embeddings", { model: opts.model, input: "hi" });
}

async function probe(opts: ProbeOptions, path: string, body: unknown): Promise<ModelProbeResult> {
  const doFetch = opts.fetchImpl ?? fetch;
  const started = Date.now();
  try {
    const res = await doFetch(`${opts.baseUrl.replace(/\/+$/, "")}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${opts.apiKey}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(opts.timeoutMs ?? DEFAULT_TIMEOUT_MS),
    });
    const elapsedMs = Date.now() - started;
    if (res.ok) return { ok: true, detail: null, elapsedMs };
    // The server's verbatim message is more useful than anything we could invent (Ollama says model not found / out of memory directly).
    const text = (await res.text().catch(() => "")).trim().slice(0, 400);
    return {
      ok: false,
      elapsedMs,
      detail: `模型 ${opts.model} 调用返回 HTTP ${res.status}${text === "" ? "" : `：${text}`}`,
    };
  } catch (e) {
    const elapsedMs = Date.now() - started;
    const reason = e instanceof Error ? e.message : String(e);
    return {
      ok: false,
      elapsedMs,
      detail: /timed?\s*out|aborted/i.test(reason)
        ? `模型 ${opts.model} 在 ${Math.round(elapsedMs / 1000)} 秒内没有响应（首次加载权重可能很慢；` +
          "内存不足时也会卡在这里)"
        : `模型 ${opts.model} 无法调用：${reason}`,
    };
  }
}
