import {
  SURVEY_OTHER_OPTION_ID, surveyChoices, type SurveyWorkflowQuestion as Question,
} from "@repo/contracts/survey-question-types";
import { editedQuestion } from "./question-operations";

export function moveEntry<T>(entries: T[], from: number, to: number) {
  const next = [...entries];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item!);
  return next;
}

export function cleanLabels(text: string, existing: string[]) {
  const seen = new Set(existing.map(value => value.trim()));
  const labels: string[] = [];
  let blanks = 0;
  let duplicates = 0;
  for (const raw of text ? text.split(/\r?\n/) : []) {
    const label = raw.trim();
    if (!label) blanks++;
    else if (seen.has(label)) duplicates++;
    else {
      seen.add(label);
      labels.push(label);
    }
  }
  return { labels, blanks, duplicates };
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
