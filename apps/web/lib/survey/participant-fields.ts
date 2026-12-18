import {
  isSurveyAnswerEmpty, validateSurveyAnswer, type SurveyWorkflowQuestion, type SurveyAnswerValue,
} from "@repo/contracts/survey-question-types";

/** Use the same validation result to focus a broken row and identify its control. */
export function participantFieldIssues(q: SurveyWorkflowQuestion, value?: SurveyAnswerValue) {
  const key = q.type.startsWith("matrix_") ? "rows" : "fields";
  const parts = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  const issues = new Map<string, { label: string; missing: boolean; message: string }>();
  if (key === "fields" && q.type !== "multiple_text" && q.type !== "address") return issues;
  for (const field of q.config?.[key] ?? []) {
    const part = parts[field.id];
    const isolated = { ...q, required: field.required ?? q.required, config: { ...q.config, [key]: [field] } };
    const [message] = validateSurveyAnswer(isolated, part === undefined ? {} : { [field.id]: part });
    if (message) issues.set(field.id, { label: field.label, missing: isSurveyAnswerEmpty(part), message });
  }
  return issues;
}

/** Replacing an exclusive choice does not consume an extra selection. */
export function selectionAtLimit(q: SurveyWorkflowQuestion, selected: string[], id: string) {
  const limit = q.config?.maxSelections;
  if (limit === undefined || selected.includes(id)) return false;
  const exclusive = q.config?.exclusiveOptionIds ?? [];
  return !exclusive.includes(id) && selected.filter(item => !exclusive.includes(item)).length >= limit;
}
