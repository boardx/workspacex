import {
  formatSurveyAnswer, isSurveyPageElement, surveyChoices, surveySelectedValues, SURVEY_OTHER_OPTION_ID,
  type SurveyResponse, type SurveyWorkflowQuestion, type SurveyAnswerValue,
} from "@repo/contracts/survey";
import { assessResponse } from "./response-assessment";
import { responseAnswers } from "./response-review";

import { csvRow } from "./survey-export";

// Preserve even author-defined suffixes like "Experience (2)" when resolving collisions.
function distinctHeaders(headers: string[]) {
  const reserved = new Set(headers);
  const next = new Map<string, number>();
  return headers.map(header => {
    let ordinal = next.get(header);
    if (ordinal === undefined) {
      next.set(header, 2);
      return header;
    }
    while (reserved.has(`${header} (${ordinal})`)) ordinal++;
    next.set(header, ordinal + 1);
    return `${header} (${ordinal})`;
  });
}

export type SurveyCsvOptions = { wide: boolean; audit?: boolean; questionIds?: string[] };
export function surveyCsvQuestions(questions: SurveyWorkflowQuestion[], anonymity: "anonymous" | "identified") {
  return questions
    .filter(q => !isSurveyPageElement(q))
    .map((question, i) => ({ question, label: `Q${i + 1} ${question.title}` }))
    .filter(({ question }) => anonymity === "identified" || !["email", "phone", "address"].includes(question.type));
}

function columnGroup(question: SurveyWorkflowQuestion, label: string, wide: boolean) {
  const multi = question.type === "multi" || question.type === "image_multi";
  if (wide && multi && question.options.length) {
    const choices = surveyChoices(question);
    if (question.config?.other) choices.push({ id: SURVEY_OTHER_OPTION_ID, label: "other" });
    const headers = choices.map(choice => `${label} · ${choice.label}`);
    if (question.config?.other) headers.push(`${label} · other_text`);
    return { headers, cells: (value?: SurveyAnswerValue) => {
      const selected = new Set(surveySelectedValues(question, value).filter(Boolean));
      const cells: string[] = choices.map(choice => selected.size ? (selected.has(choice.id) ? "1" : "0") : "");
      if (question.config?.other) {
        const other = value && typeof value === "object" && !Array.isArray(value) ? value.other : undefined;
        cells.push(selected.has(SURVEY_OTHER_OPTION_ID) && typeof other === "string" ? other : "");
      }
      return cells;
    } };
  }
  const rows = question.config?.rows;
  if (wide && question.type.startsWith("matrix_") && rows?.length) {
    return {
      headers: rows.map(row => `${label} · ${row.label}`),
      cells: (value?: SurveyAnswerValue) => rows.map(row => {
        const raw = value && typeof value === "object" && !Array.isArray(value) && Object.hasOwn(value, row.id)
          ? value[row.id] : undefined;
        if (!raw?.length) return "";
        return formatSurveyAnswer(question, raw);
      }),
    };
  }
  const file = question.type === "file" || question.type === "signature";
  return {
    headers: [label + (file ? " (count)" : "")],
    cells: (value?: SurveyAnswerValue) => {
      if (file) return [Array.isArray(value) ? String(value.length) : ""];
      return [value === undefined ? "" : formatSurveyAnswer(question, value)];
    },
  };
}

export function csvLayout(questions: SurveyWorkflowQuestion[], anonymity: "anonymous" | "identified", options: SurveyCsvOptions) {
  const identified = anonymity === "identified";
  const allowed = options.questionIds && new Set(options.questionIds);
  const columns = surveyCsvQuestions(questions, anonymity)
    .filter(({ question }) => !allowed || allowed.has(question.id))
    .map(({ question, label }) => ({ id: question.id, ...columnGroup(question, label, options.wide) }));
  const headers = [
    "response_id", "submitted_at_utc", "duration_seconds", "quality", "analysis",
    ...(identified ? ["submitter"] : []),
    ...(options.audit ? ["eligible", "answered", "missing_required", "invalid", "skipped", "completion_pct"] : []),
    ...distinctHeaders(columns.flatMap(group => group.headers)),
  ];
  return { headers, columns, identified };
}

export function surveyResponseCsv(
  responses: SurveyResponse[],
  questions: SurveyWorkflowQuestion[],
  anonymity: "anonymous" | "identified",
  options: SurveyCsvOptions = { wide: false },
) {
  const { headers, columns, identified } = csvLayout(questions, anonymity, options);
  const header = csvRow(headers);
  const rows = responses.map(response => {
    const { answers, sample } = responseAnswers(response, questions);
    const stats = options.audit ? assessResponse(questions, sample) : null;
    return csvRow([
      response.id, response.submittedAt, String(response.durationSeconds), response.quality, response.analysis ?? "included",
      ...(identified ? [response.submitter ?? ""] : []),
      ...(stats ? [
        stats.eligible, stats.answered, stats.missingRequired, stats.invalid, stats.skipped,
        stats.completion === null ? "" : Math.round(stats.completion * 10000) / 100,
      ].map(String) : []),
      ...columns.flatMap(group => group.cells(answers.get(group.id))),
    ]);
  });
  return "\uFEFF" + [header, ...rows].join("\r\n") + "\r\n";
}
