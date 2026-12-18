import {
  isSurveyPageElement, surveyReportAnswer, surveyReportSample,
  type SurveyResponse, type SurveyWorkflowQuestion,
} from "@repo/contracts/survey";

type AnswerState = ReturnType<typeof surveyReportAnswer>["state"];
export type Assessment = {
  eligible: number;
  answered: number;
  missingRequired: number;
  invalid: number;
  skipped: number;
  completion: number | null;
  material: boolean;
  target?: AnswerState;
};

/** Review every submission, including those currently outside the report sample. */
export function assessResponse(
  questions: SurveyWorkflowQuestion[], row: ReturnType<typeof surveyReportSample>, target?: string,
) {
  const summary: Assessment = {
    eligible: 0, answered: 0, missingRequired: 0, invalid: 0, skipped: 0, material: false, completion: null,
  };
  for (const q of questions) {
    if (isSurveyPageElement(q)) continue;
    const { state } = surveyReportAnswer(q, row);
    if (q.id === target) summary.target = state;
    if (state === "skipped") {
      summary.skipped++;
      continue;
    }
    summary.eligible++;
    if (state === "answered") summary.answered++;
    if (state === "invalid") summary.invalid++;
    if (state === "missing" && q.required) summary.missingRequired++;
    const value = row.answers[q.id];
    if ((q.type === "file" || q.type === "signature") && Array.isArray(value) && value.some(id => id.trim())) {
      summary.material = true;
    }
  }
  if (summary.eligible) summary.completion = summary.answered / summary.eligible;
  return summary;
}

export function matchesExclusionReason(response: SurveyResponse, term: string) {
  const matches = (reason?: string) => reason?.toLocaleLowerCase().includes(term);
  return matches(response.exclusionReason) ||
    response.analysisHistory?.some(entry => entry.analysis === "excluded" && matches(entry.reason));
}
