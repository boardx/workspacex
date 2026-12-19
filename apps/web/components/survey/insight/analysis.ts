import {
  isSurveyPageElement,
  surveyChoices,
  surveySelectedValues,
  SURVEY_OTHER_OPTION_ID,
  type SurveyWorkflowQuestion,
} from "@repo/contracts/survey-question-types";
import {
  surveyReportSample,
  surveyReportAnswer,
  isValidSurveyResponse,
  surveyReportNumber,
  SURVEY_REPORT_SHARE_MIN_SAMPLE as minimum,
} from "@repo/contracts/survey-report";
import { isMultiple, measureOf, type AnalysisBatch } from "@/lib/survey/summary-measures";

export type Day = { date: string; total: number; valid: number };
export type Count = { label: string; num: number };
export type Measure = {
  id: string;
  name: string;
  multiple: boolean;
  base: number;
  visible: number;
  options: Count[];
  score?: string;
  matrix?: number[][];
};

import { localDate } from "@/lib/survey/local-range";
export { localDate };

function accumulator(q: SurveyWorkflowQuestion, index: number, english: boolean) {
  const method = measureOf(q);
  const options = method === "percentage" ? surveyChoices(q) : [];
  if (method === "percentage" && q.config?.other)
    options.push({ id: SURVEY_OTHER_OPTION_ID, label: english ? "Other (write-in)" : "其他（补充填写）" });
  const counts = new Map(options.map(({ id, label }) => [id, { label, num: 0 }]));
  // Keep bounded sufficient statistics. Never retain free text, contact details or files.
  const pairs = new Map<string, Map<string, number>>();
  let base = 0,
    visible = 0,
    total = 0,
    n = 0;
  const multiple = isMultiple(q);
  function add(row: ReturnType<typeof surveyReportSample>) {
    const answer = surveyReportAnswer(q, row);
    if (answer.state !== "skipped") visible++;
    if (answer.state !== "answered") return;
    base++;
    if (method === "percentage") {
      const keys = [...new Set(surveySelectedValues(q, answer.value))].filter((k) => counts.has(k));
      for (const a of keys) {
        counts.get(a)!.num++;
        if (!multiple) continue;
        const map = pairs.get(a) ?? new Map<string, number>();
        pairs.set(a, map);
        for (const b of keys) map.set(b, (map.get(b) ?? 0) + 1);
      }
    } else if (method === "mean" || method === "nps") {
      const value = method === "nps" ? Number(answer.value) : surveyReportNumber(q, answer.value);
      if (value !== undefined && Number.isFinite(value)) {
        total += method === "nps" ? (value >= 9 ? 100 : value <= 6 ? -100 : 0) : value;
        n++;
      }
    }
  }
  function finish(): Measure {
    const rank = Array.from(counts).sort(([, a], [, b]) => b.num - a.num);
    const top = rank.slice(0, 6);
    const matrix =
      multiple && top.length > 1 ? top.map(([a]) => top.map(([b]) => pairs.get(a)?.get(b) ?? 0)) : undefined;
    const score =
      n >= minimum && n === base && Number.isFinite(total)
        ? (method === "nps" ? "NPS " : english ? "Mean " : "均值 ") +
          (total / n).toFixed(2) +
          (q.config?.preset === "percentage" ? "%" : "")
        : undefined;
    return {
      id: q.id,
      name: "Q" + (index + 1) + "  " + q.title,
      multiple,
      base,
      visible,
      score,
      options: base >= minimum ? rank.map(([, o]) => o) : [],
      matrix: base >= minimum ? matrix : undefined,
    };
  }
  return { add, finish };
}

/** A published snapshot and a single batch are required. Both views use the same projection. */
export function analyze({ questions, responses }: AnalysisBatch, english: boolean, from = "", until = "") {
  const days = new Map<string, Day>();
  const items = questions.filter((q) => !isSurveyPageElement(q)).map((q, i) => accumulator(q, i, english));
  const durations: number[] = [];
  let submitted = 0,
    valid = 0,
    excluded = 0;
  for (const response of responses) {
    const date = localDate(new Date(response.submittedAt));
    if ((from && date < from) || (until && date > until)) continue;
    const day = days.get(date) ?? { date, total: 0, valid: 0 };
    days.set(date, day);
    day.total++;
    submitted++;
    if (response.analysis === "excluded") excluded++;
    if (!isValidSurveyResponse(response)) continue;
    day.valid++;
    valid++;
    durations.push(response.durationSeconds);
    const row = surveyReportSample(questions, response);
    for (const item of items) item.add(row);
  }
  durations.sort((a, b) => a - b);
  const mid = Math.floor(valid / 2);
  const seconds = valid ? Math.round((durations[mid]! + durations[Math.floor((valid - 1) / 2)]!) / 2) : 0;
  const duration = valid
    ? [Math.floor(seconds / 60), seconds % 60].map((v) => String(v).padStart(2, "0")).join(":")
    : "—";
  // Nearest-rank quartiles only for reportable samples, no respondent-level values leave this function.
  const durationBand =
    valid >= minimum ? [0.25, 0.75].map((p) => durations[Math.ceil(valid * p) - 1]!) : undefined;
  const timeline = [...days.values()].sort((a, b) => a.date.localeCompare(b.date));
  const measures = items.map((item) => item.finish());
  return {
    submitted,
    valid,
    excluded,
    pending: submitted - valid - excluded,
    duration,
    durationBand,
    timeline,
    from,
    until,
    measures,
  };
}
export type Insights = ReturnType<typeof analyze>;
