import { parseExecutionEvent, type ExecutionEvent } from "@repo/contracts/execution-journal";
import { apiRequest } from "@/lib/api-client";
/** Shared cursor reader for initial replay and resumed run tails. */
export async function readExecutionPage(runId: string, afterSeq: number, bearer?: string, signal?: AbortSignal) {
  const result = await apiRequest<{ events: unknown[]; legacyEvents?: unknown[]; nextSeq: number | null }>(
    `/agent-runs/${encodeURIComponent(runId)}/execution-events?afterSeq=${afterSeq}`,
    { sessionToken: bearer, signal },
  );
  const valid = (events: unknown[]) => events.map(parseExecutionEvent)
    .filter((event): event is ExecutionEvent => event !== null && event.runId === runId && event.seq > afterSeq);
  const current = valid(result.events);
  const legacy = afterSeq === -1 ? valid(result.legacyEvents ?? []) : [];
  const nextSeq = result.nextSeq === null || current.length === 0
    ? null
    : current.reduce((latest, event) => Math.max(latest, event.seq), afterSeq);
  return { events: [...legacy, ...current], nextSeq };
}
