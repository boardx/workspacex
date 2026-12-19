import type { SurveyWorkflowQuestion } from "@repo/contracts/survey-question-types";

export function surveyQuestionPages(questions: SurveyWorkflowQuestion[], singleStep = false): SurveyWorkflowQuestion[][] {
  const pages: SurveyWorkflowQuestion[][] = [[]];
  for (const question of questions) {
    const page = pages[pages.length - 1]!;
    if (question.type !== "page_break") page.push(question);
    else if (page.length) pages.push([]);
  }
  if (pages.length > 1 && !pages.at(-1)?.length) pages.pop();
  if (!singleStep) return pages;
  // Keep introductory text with the question it precedes, without moving it across a page break.
  return pages.flatMap(page => {
    const steps: SurveyWorkflowQuestion[][] = [];
    let pending: SurveyWorkflowQuestion[] = [];
    for (const question of page) {
      pending.push(question);
      if (question.type !== "description") {
        steps.push(pending);
        pending = [];
      }
    }
    if (!steps.length) return [pending];
    steps[steps.length - 1]!.push(...pending);
    return steps;
  });
}

/** Switch layouts without losing the current question or its answers. */
export function pageForItems(pages: SurveyWorkflowQuestion[][], current: SurveyWorkflowQuestion[], lastEditedId?: string) {
  const anchor = current.find(q => q.id === lastEditedId) ?? current.find(q => q.type !== "description") ?? current[0];
  return anchor ? Math.max(0, pages.findIndex(page => page.some(q => q.id === anchor.id))) : 0;
}

/** A directory jump can leave another page's validation unfinished. Drop hidden errors. */
export function mergePageErrors(
  visible: SurveyWorkflowQuestion[],
  checked: SurveyWorkflowQuestion[],
  previous: Record<string, string[]>,
  current: Record<string, string[]>,
) {
  const checkedIds = new Set(checked.map(q => q.id));
  return Object.fromEntries(visible.flatMap(({ id }) => {
    const messages = checkedIds.has(id) ? current[id] : previous[id];
    return messages?.length ? [[id, messages] as const] : [];
  }));
}
