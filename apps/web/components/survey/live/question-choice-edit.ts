import {
  SURVEY_OTHER_OPTION_ID, SurveyQuestionConfigSchema, surveyChoices, type SurveyWorkflowQuestion as Question,
} from "@repo/contracts/survey-question-types";
import { SurveyDraftInputSchema } from "@repo/contracts/survey-runtime";
import { editedQuestion } from "./question-operations";

export function moveEntry<T>(entries: T[], from: number, to: number) {
  const next = [...entries];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item!);
  return next;
}

const options = SurveyDraftInputSchema.shape.questions.element.shape.options.removeDefault();
const rows = SurveyQuestionConfigSchema.shape.rows.unwrap();
const fields = SurveyQuestionConfigSchema.shape.fields.unwrap();
export const labelLimits = {
  choices: { count: options._def.maxLength?.value, length: options.element.maxLength },
  rows: { count: rows._def.maxLength?.value, length: rows.element.shape.label.maxLength },
  fields: { count: fields._def.maxLength?.value, length: fields.element.shape.label.maxLength },
};

export function unusedLabel(base: string, items: { label: string }[]) {
  const taken = new Set(items.map(item => item.label.trim()));
  if (!taken.has(base)) return base;
  let i = 2;
  while (taken.has(base + " " + i)) i++;
  return base + " " + i;
}

// Only strip consecutive list numbers or a consistent bullet. Preserve the label's original width.
export function unnumber(text: string) {
  const lines = text.trim().split(/\r?\n/);
  if (lines.length < 2) return;
  const output: string[] = [];
  let bullet: string | undefined;
  for (const line of lines) {
    const marker = /^\s*([•●○▪◦·]|[-*](?=\s))\s*(\S.*)$/.exec(line);
    if (marker) {
      if (output.length && marker[1] !== bullet) return;
      bullet = marker[1];
      output.push(marker[2]!.trim());
      continue;
    }
    if (bullet) return;
    const entry = /^\s*(?:[(（]([0-9０-９]{1,3})[)）]|([0-9０-９]{1,3})(?:[.．](?![0-9０-９])|[、)）]))\s*(\S.*)$/.exec(line);
    if (!entry || Number((entry[1] ?? entry[2])!.normalize("NFKC")) !== output.length + 1) return;
    output.push(entry[3]!.trim());
  }
  return output.join("\n");
}

export function cleanLabels(text: string, existing: string[], max?: number | null, limit?: number) {
  const seen = new Map(existing.map(value => [value.trim(), 0]));
  const labels: string[] = [];
  let blanks = 0;
  let duplicates = 0;
  let conflict: { line: number; previous: number } | undefined;
  let oversized: number | undefined;
  let overflow: number | undefined;
  let line = 0;
  for (const raw of text ? text.split(/\r?\n/) : []) {
    const label = raw.trim();
    line++;
    if (max && label.length > max) oversized ??= line;
    if (!label) blanks++;
    else if (seen.has(label)) {
      conflict ??= { line, previous: seen.get(label)! };
      duplicates++;
    } else {
      seen.set(label, line);
      labels.push(label);
      if (limit !== undefined && existing.length + labels.length > limit) overflow ??= line;
    }
  }
  return { labels, blanks, duplicates, conflict, oversized, overflow };
}

// Keep the contract's label fallback for old questions without explicit option IDs.
function referencedChoiceIds(q: Question, questions: Question[]) {
  const choices = surveyChoices(q);
  const linked = new Set([
    ...Object.keys(q.config?.images ?? {}),
    ...(q.config?.exclusiveOptionIds ?? []),
    ...(q.config?.jumpTo ?? []).map(rule => rule.optionId),
  ]);
  for (const item of questions) {
    for (const rule of item.config?.visibleWhen ?? []) {
      if (rule.questionId !== q.id) continue;
      const option = choices.find(choice => choice.id === rule.value || choice.label === rule.value);
      if (option) linked.add(option.id);
    }
  }
  return linked;
}

export function pastedOptionIds(q: Question, questions: Question[], labels: string[]) {
  const current = surveyChoices(q);
  const used = new Set<string>();
  const linked = referencedChoiceIds(q, questions);
  const matches = labels.map(label => {
    const match = current.find(item => item.label.trim() === label && !used.has(item.id));
    if (match) used.add(match.id);
    return match?.id;
  });
  return matches.map((id, index) => {
    if (id) return id;
    // A new label at the same index must not silently inherit someone else's logic or image.
    const previous = current[index]?.id;
    return previous && !used.has(previous) && !linked.has(previous) ? previous : crypto.randomUUID();
  });
}

export function choiceChangePlan(questions: Question[], previous: Question, next: Question) {
  const before = surveyChoices(previous);
  const remaining = new Set(surveyChoices(next).map(item => item.id));
  const removed = before.filter(choice => !remaining.has(choice.id));
  const removedOther = !!previous.config?.other && !next.config?.other;
  const removedIds = new Set(removed.map(choice => choice.id));
  const jumps = previous.config?.jumpTo?.filter(rule => removedIds.has(rule.optionId)) ?? [];
  const affected: Array<{ question: Question; count: number }> = [];
  const updated = questions.map(item => {
    if (item.id === next.id) return editedQuestion(next);
    const rules = item.config?.visibleWhen;
    if (!rules?.some(rule => rule.questionId === previous.id)) return item;
    const visibleWhen = rules.flatMap(rule => {
      if (rule.questionId !== previous.id) return [rule];
      if (removedOther && rule.value === SURVEY_OTHER_OPTION_ID) return [];
      const original = before.find(c => c.id === rule.value || c.label === rule.value);
      if (!original) return [rule];
      if (removedIds.has(original.id)) return [];
      // An inline rename retains the stable ID even for conditions saved with a legacy label.
      if (original.id !== rule.value && !next.options.includes(original.label)) return [{ ...rule, value: original.id }];
      return [rule];
    });
    if (visibleWhen.length !== rules.length) affected.push({ question: item, count: rules.length - visibleWhen.length });
    if (visibleWhen.every((rule, i) => rule === rules[i]) && visibleWhen.length === rules.length) return item;
    return editedQuestion({ ...item, config: { ...item.config, visibleWhen } });
  });
  const hasMetadata = removed.some(({ id }) =>
    previous.config?.exclusiveOptionIds?.includes(id) || previous.config?.images?.[id]);
  return { updated, affected, removed, removedOther, jumps, previous, needsConfirmation: !!(hasMetadata || jumps.length || affected.length) };
}
