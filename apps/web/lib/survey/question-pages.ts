import type { SurveyWorkflowQuestion } from "@repo/contracts/survey-question-types";

export function surveyQuestionPages(questions: SurveyWorkflowQuestion[]): SurveyWorkflowQuestion[][] {
  const pages: SurveyWorkflowQuestion[][] = [[]];
  for (const question of questions) {
    const page = pages[pages.length - 1]!;
    if (question.type !== "page_break") page.push(question);
    else if (page.length) pages.push([]);
  }
  if (pages.length > 1 && !pages.at(-1)?.length) pages.pop();
  return pages;
}
