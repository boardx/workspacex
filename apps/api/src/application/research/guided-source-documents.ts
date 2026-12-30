import { createHash } from "node:crypto";
import { research as C } from "@repo/contracts";
import { ResearchRuntimeError, type GuidedSearchPort, type ResearchRuntime } from "./guided-runtime-ports";
import { boundedWork } from "./guided-bounded-work";
import { clipSourceText, normalizeSourceText } from "./guided-source-text";

/** An extractive summary keeps every statement traceable to the fetched document. */
function summarizeBody(text: string): string {
  const paragraphs = text.split(/\n\s*\n/).map((part) => part.replace(/\s+/g, " ").trim()).filter(Boolean);
  const summary = paragraphs.slice(0, 3).join("\n\n");
  return clipSourceText(summary, 2000).trim();
}

function dedupKey(url: string): string {
  try {
    const parsed = new URL(url.trim());
    parsed.hash = "";
    for (const k of [...parsed.searchParams.keys()]) {
      if (/^(utm_|fbclid|gclid|ref|spm)$/i.test(k)) parsed.searchParams.delete(k);
    }
    parsed.hostname = parsed.hostname.toLowerCase();
    return parsed.toString().replace(/\/$/, "");
  } catch {
    return url;
  }
}

export async function collectSourceDocuments(sources: ResearchRuntime["sources"], read: NonNullable<GuidedSearchPort["read"]>, persist: () => Promise<void>, options: { retryTransient?: boolean; signal?: AbortSignal } = {}) {
  const pending = sources.filter((source) => source.decision === "accepted" && !source.document
    && (!source.documentError || (options.retryTransient && source.documentError === "unavailable")));
  const inFlight = new Map<string, ReturnType<NonNullable<GuidedSearchPort["read"]>>>();
  const readDeduped = (url: string) => {
    const key = dedupKey(url);
    let task = inFlight.get(key);
    if (!task) {
      task = read(url, options.signal ? { signal: options.signal } : undefined);
      inFlight.set(key, task);
    }
    return task;
  };
  await boundedWork(pending, 3, (source) => readDeduped(source.url), async (source, result) => {
      options.signal?.throwIfAborted();
      try {
        if (result.status === "rejected") throw result.reason;
        const text = normalizeSourceText(result.value.text);
        source.document = C.GuidedResearchDocument.parse({
          url: source.url, retrievedAt: new Date().toISOString(), text,
          contentKind: result.value.contentKind, truncated: result.value.truncated,
          contentHash: createHash("sha256").update(text).digest("hex"),
          summary: summarizeBody(text),
        });
        delete source.documentError;
      } catch (error) {
        const reason = error instanceof ResearchRuntimeError ? error.reasonCode : "RESEARCH_DOCUMENT_UNAVAILABLE";
        source.documentError = reason.includes("BLOCKED") ? "blocked" : reason.includes("UNSUPPORTED") ? "unsupported" : reason.includes("EMPTY") ? "empty" : reason.includes("TOO_LARGE") ? "too_large" : "unavailable";
      }
      await persist();
  }, async () => { options.signal?.throwIfAborted(); });
}
