import {
  formatSurveyAnswer, isSurveyPageElement, type SurveyResponse, type SurveyWorkflowQuestion,
} from "@repo/contracts/survey";

function csvCell(raw: string): string {
  // Spreadsheet apps can trim leading whitespace and controls before evaluating formulas.
  const value = /^[\s\p{Cc}]*[=+@\-＝＋＠－]/u.test(raw) ? "'" + raw : raw;
  return '"' + value.replaceAll('"', '""') + '"';
}

function csvRow(values: string[]): string {
  return values.map(csvCell).join(",");
}

/** Stable metadata headers across UI languages, one column per answered question type. */
export function surveyResponseCsv(
  responses: SurveyResponse[],
  questions: SurveyWorkflowQuestion[],
  anonymity: "anonymous" | "identified",
) {
  const identified = anonymity === "identified";
  const columns = questions
    .filter(q => !isSurveyPageElement(q))
    .map((question, i) => ({ question, number: i + 1 }))
    .filter(({ question }) => identified || !["email", "phone", "address"].includes(question.type));
  const header = csvRow([
    "response_id", "submitted_at_utc", "duration_seconds", "quality", "analysis",
    ...(identified ? ["submitter"] : []),
    ...columns.map(({ question: q, number }) => `Q${number} ${q.title}${q.type === "file" || q.type === "signature" ? " (count)" : ""}`),
  ]);
  const rows = responses.map(response => {
    const answers = new Map(response.answers.map(answer => [answer.questionId, answer.value]));
    return csvRow([
      response.id, response.submittedAt, String(response.durationSeconds), response.quality, response.analysis ?? "included",
      ...(identified ? [response.submitter ?? ""] : []),
      ...columns.map(({ question }) => {
        const value = answers.get(question.id);
        if (value === undefined) return "";
        if (question.type === "file" || question.type === "signature") {
          return Array.isArray(value) ? String(value.length) : "";
        }
        return formatSurveyAnswer(question, value);
      }),
    ]);
  });
  return "\uFEFF" + [header, ...rows].join("\r\n") + "\r\n";
}
