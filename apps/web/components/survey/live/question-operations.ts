import type { SurveyWorkflowQuestion as Question } from "@repo/contracts/survey-question-types";
import type { DisplayType } from "@/lib/survey/question-display";

export const keepsChoiceOptions = (from: DisplayType, to: DisplayType) =>
  (from === "single" && to === "dropdown") || (from === "dropdown" && to === "single");

export function editedQuestion(question: Question): Question {
  return question.provenance?.certifiedAt
    ? { ...question, provenance: { ...question.provenance, certifiedAt: undefined } }
    : question;
}

/** Moving an item must not silently reverse a condition or a jump. */
export function moveQuestion(questions: Question[], from: number, to: number) {
  if (from < 0 || to < 0 || !questions[from] || !questions[to]) return null;
  const next = [...questions];
  next.splice(from, 1);
  next.splice(to, 0, questions[from]!);
  const before = new Map(questions.map((item, index) => [item.id, index]));
  const after = new Map(next.map((item, index) => [item.id, index]));
  const crossed = (source: string, target: string) =>
    before.has(source) && before.has(target) &&
    before.get(source)! < before.get(target)! && after.get(source)! > after.get(target)!;
  const breaksRule = next.some(item =>
    item.config?.visibleWhen?.some(rule => crossed(rule.questionId, item.id)) ||
    item.config?.jumpTo?.some(rule => crossed(item.id, rule.targetId)),
  );
  return breaksRule ? null : next;
}

export function planQuestionRemoval(questions: Question[], id: string) {
  const affected: Array<{ item: Question; conditions: number; jumps: number }> = [];
  const next = questions.filter(item => item.id !== id).map(item => {
    const config = item.config;
    if (!config) return item;
    const visibleWhen = config.visibleWhen?.filter(rule => rule.questionId !== id);
    const jumpTo = config.jumpTo?.filter(rule => rule.targetId !== id);
    const conditions = (config.visibleWhen?.length ?? 0) - (visibleWhen?.length ?? 0);
    const jumps = (config.jumpTo?.length ?? 0) - (jumpTo?.length ?? 0);
    if (!conditions && !jumps) return item;
    affected.push({ item, conditions, jumps });
    return editedQuestion({ ...item, config: { ...config, visibleWhen, jumpTo } });
  });
  return { next, affected };
}
