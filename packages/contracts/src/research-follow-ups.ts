import type { z } from "zod";
import type { GuidedResearchRuntime } from "./research";

type Runtime = z.infer<typeof GuidedResearchRuntime>;
type Message = Runtime["messages"][number];

function matchesQuestion(last: Message | undefined, text: string) {
  return last?.node === "report" && last.role === "user" && last.text.trim() === text.trim();
}

/** Check the snapshot before claim clears the error. An answered turn is never a retry. */
export function reportFollowUpRetryId(state: Runtime, text: string) {
  const last = state.messages.at(-1);
  const interrupted = state.busy && state.leaseUntil && Date.parse(state.leaseUntil) <= Date.now();
  return state.completed && state.report && (state.errorCode || interrupted) && matchesQuestion(last, text)
    ? last?.id : undefined;
}

/** Keep every original record, grouping only consecutive unanswered report questions. */
export function groupReportFollowUps(messages: readonly Message[]) {
  const groups: Message[][] = [];
  for (const message of messages) {
    const group = groups.at(-1);
    if (group && message.node === "report" && message.role === "user" && matchesQuestion(group[0], message.text)) {
      group.push(message);
    } else {
      groups.push([message]);
    }
  }
  return groups;
}
