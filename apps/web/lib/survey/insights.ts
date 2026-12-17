import {
  isSurveyPageElement, isValidSurveyResponse, surveyReportAnswer, surveyReportNumber, surveyReportSample,
  type SurveyResponse, type SurveyWorkflowQuestion,
} from "@repo/contracts/survey";

export { surveyNpsBreakdown } from "@repo/contracts/survey";

export type SurveyCoverage = {
  answered: number;
  skipped: number;
  missing: number;
  invalid: number;
  numbers: number[];
  texts: string[];
};

export function surveyCoverage(questions: SurveyWorkflowQuestion[], responses: readonly SurveyResponse[]) {
  const items = questions.filter(q => !isSurveyPageElement(q));
  const result = new Map<string, SurveyCoverage>();
  for (const q of items) {
    result.set(q.id, { answered: 0, skipped: 0, missing: 0, invalid: 0, numbers: [], texts: [] });
  }
  const samples = responses.filter(isValidSurveyResponse);
  samples.sort((a, b) => Date.parse(b.submittedAt) - Date.parse(a.submittedAt));
  for (const response of samples) {
    const row = surveyReportSample(questions, response);
    for (const question of items) {
      const coverage = result.get(question.id)!;
      const answer = surveyReportAnswer(question, row);
      coverage[answer.state]++;
      if (answer.state !== "answered") continue;
      if (question.type === "open" || question.type === "short") {
        if (typeof answer.value === "string") coverage.texts.push(answer.value);
      } else {
        const number = surveyReportNumber(question, answer.value);
        if (number !== undefined) coverage.numbers.push(number);
      }
    }
  }
  for (const data of result.values()) data.numbers.sort((a, b) => a - b);
  return result;
}

/** Linear interpolation between adjacent observations. Empty samples have no quantile. */
export function surveyPercentile(sortedNumbers: readonly number[], fraction: 0.25 | 0.5 | 0.75) {
  if (!sortedNumbers.length) return undefined;
  const position = (sortedNumbers.length - 1) * fraction;
  const lower = Math.floor(position);
  const weight = position - lower;
  return sortedNumbers[lower]! * (1 - weight) + sortedNumbers[Math.ceil(position)]! * weight;
}

export function surveyTimeline(responses: readonly SurveyResponse[], interval: "day" | "week") {
  const buckets = new Map<string, { date: string; total: number; valid: number }>();
  for (const row of responses) {
    const submitted = new Date(row.submittedAt);
    if (!Number.isFinite(submitted.getTime())) continue;
    if (interval === "week") {
      const sinceMonday = (submitted.getUTCDay() + 6) % 7;
      submitted.setUTCDate(submitted.getUTCDate() - sinceMonday);
    }
    const date = submitted.toISOString().slice(0, 10);
    const bucket = buckets.get(date) ?? { date, total: 0, valid: 0 };
    bucket.total++;
    if (isValidSurveyResponse(row)) bucket.valid++;
    buckets.set(date, bucket);
  }
  return [...buckets.values()].sort((a, b) => a.date.localeCompare(b.date));
}
