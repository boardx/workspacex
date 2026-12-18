import {
  formatSurveyAnswer, surveyReportSample, surveySelectedValues,
  type SurveyResponse, type SurveyWorkflowQuestion,
} from "@repo/contracts/survey";

import { assessResponse, matchesExclusionReason } from "./response-assessment";

type Questions = ReadonlyMap<string, SurveyWorkflowQuestion>;
export const emptyResponseFilter = {
  check: "", maxCompletion: "", auditQuestion: "", auditState: "", reason: "",
  from: "", to: "", min: "", max: "", questionId: "", optionId: "", order: "source",
};
export type ResponseFilter = typeof emptyResponseFilter;

// Reordering a selection must not change its membership.
export function responseScopeChanged(a: ResponseFilter, b: ResponseFilter) {
  return a.from !== b.from || a.to !== b.to || a.min !== b.min || a.max !== b.max ||
    a.questionId !== b.questionId || a.optionId !== b.optionId ||
    a.check !== b.check || a.maxCompletion !== b.maxCompletion || a.reason !== b.reason ||
    a.auditQuestion !== b.auditQuestion || a.auditState !== b.auditState;
}

export function responseFilterIssue({ from, to, min, max, maxCompletion }: ResponseFilter) {
  if (maxCompletion && (!Number.isFinite(Number(maxCompletion)) || Number(maxCompletion) < 0 || Number(maxCompletion) > 100)) {
    return "survey.results.completionError";
  }
  if (from && to && from > to) return "survey.results.dateError";
  if ([min, max].some(value => value && (!Number.isSafeInteger(Number(value)) || Number(value) < 0)) ||
      (min && max && Number(min) > Number(max))) return "survey.results.durationError";
}

// Match the report's duplicate handling before resolving which branch was visible.
export function responseAnswers(response: SurveyResponse, questions: SurveyWorkflowQuestion[]) {
  const sample = surveyReportSample(questions, response);
  const { answers: unique, visible } = sample;
  const answers = new Map(Object.entries(unique).filter(([id]) => visible.has(id)));
  return { answers, visible, sample };
}

function localDay(iso: string) {
  const date = new Date(iso);
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
}

export function responseSearchMatch(
  response: SurveyResponse, questionById: Questions, term: string, identified: boolean,
  answers: ReturnType<typeof responseAnswers>["answers"],
) {
  function match(value: string, label: string) {
    const at = value.toLocaleLowerCase().indexOf(term);
    if (at < 0) return;
    const end = at + term.length;
    return {
      label, before: (at > 24 ? "…" : "") + value.slice(Math.max(0, at - 24), at),
      hit: value.slice(at, end), after: value.slice(end, end + 38) + (end + 38 < value.length ? "…" : ""),
    };
  }
  if (identified && response.submitter) {
    const submitter = match(response.submitter, "");
    if (submitter) return submitter;
  }
  for (const [id, value] of answers) {
    const question = questionById.get(id);
    if (!question || question.type === "file" || question.type === "signature") continue;
    const result = match(formatSurveyAnswer(question, value), question.title);
    if (result) return result;
  }
}

export function filterSurveyResponses(
  responses: SurveyResponse[],
  questionById: Questions,
  searchTerm: string,
  quality: string,
  identified = false,
  filter = emptyResponseFilter,
) {
  if (responseFilterIssue(filter)) return [];
  const questions = [...questionById.values()];
  const target = questionById.get(filter.questionId);
  const { from, to, min, max, order } = filter;
  const ranked = order === "leastComplete" || order === "mostComplete";
  const scores = new Map<SurveyResponse, number | null>();
  const reason = filter.reason.trim().toLocaleLowerCase();
  const inspect = ranked || filter.maxCompletion || filter.check || filter.auditState;
  const filtered = responses.filter(response => {
    if (quality === "excluded" ? response.analysis !== "excluded" :
        quality !== "all" && (response.analysis === "excluded" || response.quality !== quality)) return false;
    if (from || to) {
      const day = localDay(response.submittedAt);
      if ((from && day < from) || (to && day > to)) return false;
    }
    if ((min && response.durationSeconds < Number(min)) || (max && response.durationSeconds > Number(max))) return false;
    if (reason && !matchesExclusionReason(response, reason)) return false;
    if (!filter.questionId && !searchTerm && !inspect) return true;
    const { answers, sample } = responseAnswers(response, questions);
    if (inspect) {
      const audit = assessResponse(questions, sample, filter.auditQuestion);
      if (filter.check === "required" && !audit.missingRequired) return false;
      if (filter.check === "invalid" && !audit.invalid) return false;
      if (filter.check === "material" && !audit.material) return false;
      if (filter.auditState && filter.auditState !== audit.target) return false;
      if (filter.maxCompletion && (audit.completion === null || audit.completion > Number(filter.maxCompletion) / 100)) return false;
      if (ranked) scores.set(response, audit.completion);
    }
    if (filter.questionId) {
      if (!target) return false;
      const selected = surveySelectedValues(target, answers.get(target.id)).filter(Boolean);
      if (!selected.length || (filter.optionId && !selected.includes(filter.optionId))) return false;
    }
    return !searchTerm || response.id.toLocaleLowerCase().includes(searchTerm) ||
      !!responseSearchMatch(response, questionById, searchTerm, identified, answers);
  });
  if (order === "source") return filtered;
  if (ranked) return filtered.sort((a, b) => {
    const left = scores.get(a), right = scores.get(b);
    if (left == null || right == null) return Number(left == null) - Number(right == null);
    return order === "leastComplete" ? left - right : right - left;
  });
  const metric = (row: SurveyResponse) => order === "newest" || order === "oldest"
    ? Date.parse(row.submittedAt) : row.durationSeconds;
  const direction = order === "newest" || order === "longest" ? -1 : 1;
  return filtered.sort((a, b) => direction * (metric(a) - metric(b)));
}
