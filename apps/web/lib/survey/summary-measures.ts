import {
  compileSurveyReport, surveyReportShareBlockedReason, SURVEY_REPORT_SHARE_MIN_SAMPLE, SurveyReportBlockSchema,
  type SurveyResponse, type SurveyWorkflowQuestion,
} from "@repo/contracts/survey";

export type AnalysisBatch = { questions: SurveyWorkflowQuestion[]; responses: SurveyResponse[] };
export type Measure = "mean" | "nps" | "percentage";

export function canGroup(q: SurveyWorkflowQuestion) {
  // Groups are labelled by the report engine. Never merge two distinct groups
  // with the same display label into one apparently large enough sample.
  return ["single", "dropdown", "image_single"].includes(q.type) && !q.config?.other &&
    q.options.length > 0 && q.options.every(label => label.trim()) && new Set(q.options).size === q.options.length;
}

export function measureOf(q: SurveyWorkflowQuestion): Measure | undefined {
  if (q.type === "nps") return "nps";
  if (["scale", "rating", "slider", "number"].includes(q.type)) return "mean";
  if (["multi", "single", "dropdown", "image_single", "image_multi"].includes(q.type)) return "percentage";
}

export function isMultiple(q: SurveyWorkflowQuestion) {
  return q.type === "multi" || q.type === "image_multi";
}

export type AggregateRow = {
  group: string;
  option: string;
  other: boolean;
  base: number;
  count: number;
  value: number;
};

/** Use report projections for both the statistic and the number of people.
 * Summing option counts would inflate the sample size of multi-select items. */
export function aggregateMeasure(batch: AnalysisBatch, question: SurveyWorkflowQuestion, group?: SurveyWorkflowQuestion) {
  const statistic = measureOf(question);
  if (!statistic || (group && (question.id === group.id || !canGroup(group)))) return { suppressed: false, exportBlocked: true, rows: [] };
  const blocks = (statistic === "percentage" ? [statistic, "count"] : [statistic]).map(kind =>
    SurveyReportBlockSchema.parse({
      id: kind, title: question.title, type: "table", statistic: kind, questionIds: [question.id],
      groupByQuestionId: group?.id, minGroupSize: SURVEY_REPORT_SHARE_MIN_SAMPLE,
    }));
  const report = compileSurveyReport({
    id: "compare", title: question.title,
    sections: [{ id: "answers", title: question.title, interpretation: false, blocks }],
  }, batch.questions, batch.responses);
  const [result, bases] = report.sections[0]!.blocks;
  // The review screen is internal. Downloads must qualify every output row,
  // including a low-count option within a group that is large enough to view.
  const exportBlocked = !!surveyReportShareBlockedReason(report);
  const denominators = new Map(bases?.rows.map(row => [row.group, row.count]));
  const rows: AggregateRow[] = [];
  let suppressed = !!result?.warnings?.length;
  const title = batch.questions.filter(q => q.title === question.title).length > 1
    ? `${question.title}（${question.id}）` : question.title;
  const prefix = title + " · ";
  const positions = new Map<string | undefined, number>();
  for (const row of result?.rows ?? []) {
    const base = statistic === "percentage" ? denominators.get(row.group) : row.count;
    if (base === undefined || base < SURVEY_REPORT_SHARE_MIN_SAMPLE) {
      suppressed = true;
      continue;
    }
    // Report percentages list the fixed choices first and append an optional
    // free-text bucket. Never infer its identity from an author's option name.
    const position = positions.get(row.group) ?? 0;
    positions.set(row.group, position + 1);
    rows.push({
      other: statistic === "percentage" && !!question.config?.other && position === question.options.length,
      group: row.group ?? "",
      option: row.label.startsWith(prefix) ? row.label.slice(prefix.length) : row.label,
      base, count: row.count, value: row.value,
    });
  }
  return { rows, suppressed, exportBlocked };
}

function signature(q: SurveyWorkflowQuestion) {
  return JSON.stringify([q.id, q.type, q.title, q.required, q.options, q.config ?? {}], (_, value: unknown) =>
    typeof value === "object" && value !== null && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)))
      : value);
}

export function comparisonIssue(previous: AnalysisBatch, current: AnalysisBatch, question: SurveyWorkflowQuestion) {
  const index = current.questions.findIndex(q => q.id === question.id);
  const before = previous.questions.findIndex(q => q.id === question.id);
  if (before < 0 || index < 0) return "survey.insights.noPreviousQuestion";
  if (signature(previous.questions[before]!) !== signature(question)) return "survey.insights.changed";
  // A different preceding question can change the eligible population.
  if (index !== before || current.questions.slice(0, index).some((q, i) => signature(q) !== signature(previous.questions[i]!))) {
    return "survey.insights.routingChanged";
  }
}
