import { aidtSituationDiagramKey, isAidtInterviewArchived, readAidtInterviews, writeAidtInterviewFinding } from "./aidt-interviews";
import type { AidtUiStageDraft } from "./types";

export { aidtSituationDiagramKey };

/** An original sequence of actions/locations, drawn from notes. It contains no photo references. */
export function situationDiagramNodes(text: string): string[] | null {
  const nodes = text.split(/\r?\n/u).map(line => line.trim()).filter(Boolean);
  return nodes.length >= 2 && nodes.length <= 6 && nodes.every(label => label.length <= 60) ? nodes : null;
}

export function readAidtSituationDiagram(draft: AidtUiStageDraft, entityId: string): string[] | null {
  const interview = readAidtInterviews(draft.fields).find(item => item.id === entityId);
  if (!interview?.consent?.notes) return null;
  return situationDiagramNodes(draft.fields[aidtSituationDiagramKey(entityId)] ?? "");
}

export function setAidtSituationDiagram(draft: AidtUiStageDraft, entityId: string, text: string): AidtUiStageDraft {
  const interview = readAidtInterviews(draft.fields).find(item => item.id === entityId);
  const nodes = situationDiagramNodes(text);
  if (!interview?.consent?.notes || isAidtInterviewArchived(draft.fields, entityId) || (text.trim() && !nodes)) return draft;
  const key = aidtSituationDiagramKey(entityId);
  const value = nodes?.join("\n") ?? "";
  if ((draft.fields[key] ?? "") === value) return draft;
  const changed = writeAidtInterviewFinding(draft, interview, {});
  const fields = { ...changed.fields };
  if (value) fields[key] = value;
  else delete fields[key];
  return { ...changed, fields };
}
