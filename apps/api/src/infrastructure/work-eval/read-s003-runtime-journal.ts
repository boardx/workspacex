import type { AgentRunStore } from "../../application/agent-run/ports";
import type { OrgId } from "../../domain/org-id";
import type { S003EvalRuntime } from "../../application/work-eval/s003-runtime-subject";

/** Read the original tenant-scoped execution journal after the host has finished the run. */
export function createS003RuntimeJournalReader(store: Required<Pick<AgentRunStore, "readExecutionEvents">>) {
  return async (orgId: OrgId, runId: string): Promise<Awaited<ReturnType<S003EvalRuntime["run"]>>["journal"]> => {
    const attemptedTools: string[] = [];
    const open = new Map<string, string>();
    const seen = new Set<string>();
    const invalid = () => { throw new Error("S003_RUNTIME_JOURNAL_INCOMPLETE"); };
    let seq = -1;
    let succeeded = false;
    for (;;) {
      const events = await store.readExecutionEvents(orgId, runId, seq);
      if (events.length === 0) break;
      for (const event of events) {
        if (event.source === "legacy" || event.runId !== runId || event.seq !== ++seq) invalid();
        if (event.kind === "status") succeeded = event.status === "succeeded";
        if (event.kind === "tool_start") {
          if (succeeded || seen.has(event.toolCallId) || !event.toolName.trim()) invalid();
          seen.add(event.toolCallId);
          open.set(event.toolCallId, event.toolName);
          attemptedTools.push(event.toolName);
        }
        if (event.kind === "tool_end") {
          if (succeeded || open.get(event.toolCallId) !== event.toolName) invalid();
          open.delete(event.toolCallId);
        }
      }
    }
    if (!succeeded || open.size !== 0) invalid();
    return { runtimeRunId: runId, complete: true, attemptedTools };
  };
}

type S003PersistedEvaluation = Omit<Awaited<ReturnType<S003EvalRuntime["run"]>>, "journal">;

/** The organizer binds a single synthetic tenant and a trusted executor that reads its stored result. */
export function createS003JournalBackedRuntime(
  orgId: OrgId,
  store: Required<Pick<AgentRunStore, "readExecutionEvents">>,
  execute: (orgId: OrgId, request: Parameters<S003EvalRuntime["run"]>[0]) => Promise<S003PersistedEvaluation>,
): S003EvalRuntime {
  const readJournal = createS003RuntimeJournalReader(store);
  return {
    async run(request) {
      const result = await execute(orgId, request);
      return { ...result, journal: await readJournal(orgId, result.runtimeRunId) };
    },
  };
}
