import {
  formatSurveyAnswer, surveySelectedValues, visibleSurveyQuestions,
  type SurveyResponse, type SurveyWorkflowQuestion,
} from "@repo/contracts/survey";

type Questions = ReadonlyMap<string, SurveyWorkflowQuestion>;
export const emptyResponseFilter = {
  from: "", to: "", min: "", max: "", questionId: "", optionId: "", order: "source",
};
export type ResponseFilter = typeof emptyResponseFilter;

// Reordering a selection must not change its membership.
export function responseScopeChanged(a: ResponseFilter, b: ResponseFilter) {
  return a.from !== b.from || a.to !== b.to || a.min !== b.min || a.max !== b.max ||
    a.questionId !== b.questionId || a.optionId !== b.optionId;
}

export function responseFilterIssue({ from, to, min, max }: ResponseFilter) {
  if (from && to && from > to) return "survey.results.dateError";
  if ([min, max].some(value => value && (!Number.isSafeInteger(Number(value)) || Number(value) < 0)) ||
      (min && max && Number(min) > Number(max))) return "survey.results.durationError";
}

// Do not let stale answers from a previous branch surface in either export or review.
export function responseAnswers(response: SurveyResponse, questions: SurveyWorkflowQuestion[]) {
  const answers = new Map(response.answers.map(a => [a.questionId, a.value]));
  const visible = questions.some(q => q.config?.visibleWhen?.length || q.config?.jumpTo?.length)
    ? new Set(visibleSurveyQuestions(questions, Object.fromEntries(answers)).map(q => q.id))
    : null;
  if (visible) {
    for (const id of answers.keys()) if (!visible.has(id)) answers.delete(id);
  }
  return { answers, visible };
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
  const filtered = responses.filter(response => {
    if (quality === "excluded" ? response.analysis !== "excluded" :
        quality !== "all" && (response.analysis === "excluded" || response.quality !== quality)) return false;
    if (from || to) {
      const day = localDay(response.submittedAt);
      if ((from && day < from) || (to && day > to)) return false;
    }
    if ((min && response.durationSeconds < Number(min)) || (max && response.durationSeconds > Number(max))) return false;
    if (!filter.questionId && !searchTerm) return true;
    const { answers } = responseAnswers(response, questions);
    if (filter.questionId) {
      if (!target) return false;
      const selected = surveySelectedValues(target, answers.get(target.id)).filter(Boolean);
      if (!selected.length || (filter.optionId && !selected.includes(filter.optionId))) return false;
    }
    return !searchTerm || response.id.toLocaleLowerCase().includes(searchTerm) ||
      !!responseSearchMatch(response, questionById, searchTerm, identified, answers);
  });
  if (order === "source") return filtered;
  const metric = (row: SurveyResponse) => order === "newest" || order === "oldest"
    ? Date.parse(row.submittedAt) : row.durationSeconds;
  const direction = order === "newest" || order === "longest" ? -1 : 1;
  return filtered.sort((a, b) => direction * (metric(a) - metric(b)));
}
