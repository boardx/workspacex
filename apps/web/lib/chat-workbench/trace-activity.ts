import type { ExecutionEvent } from "@repo/contracts/execution-journal";

/** A catalogue read is not a skill invocation. The tool stream and the skill
 * journal can both describe the same call, including retries with a source id. */
export function summarizeTraceActivity(events: readonly ExecutionEvent[]) {
  const available = new Set<string>();
  const calls = new Set<string>();
  const tools = new Set<string>();
  const canonical = new Map<string, string>();
  const facts: string[] = [];
  let started = false;
  let answered = false;
  let direct = true;
  let previous: number | undefined;
  for (const event of events) {
    if (event.source === "legacy" || (previous === undefined ? event.seq > 1 : event.seq !== previous + 1)) direct = false;
    previous = event.seq;
    switch (event.kind) {
      case "status":
        if (event.status === "running") started = true;
        else if (event.status !== "succeeded") direct = false;
        break;
      case "text_delta": if (event.delta.trim()) answered = true; break;
      case "final_message": answered = true; break;
      case "skill_activity":
        if (event.fact.stage === "metadata_discovered") available.add(event.fact.skillId);
        else {
          direct = false;
          if ("toolCallId" in event.fact) facts.push(event.fact.toolCallId);
        }
        break;
      case "tool_start":
      case "tool_end": {
        direct = false;
        const id = event.sourceToolCallId ?? event.toolCallId;
        if (event.toolName === "call_skill") {
          canonical.set(event.toolCallId, id);
          calls.add(id);
        } else tools.add(id);
        break;
      }
      default: direct = false; // Interruptions, partial logs, progress without a start.
    }
  }
  for (const id of facts) calls.add(canonical.get(id) ?? id);
  const last = events.at(-1);
  return {
    available: available.size, skills: calls.size, tools: tools.size,
    direct: direct && started && answered && last?.kind === "status" && last.status === "succeeded",
  };
}
