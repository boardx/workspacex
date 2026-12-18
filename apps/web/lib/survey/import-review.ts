import { isSurveyPageElement, type SurveyQuestionType } from "@repo/contracts/survey-question-types";
import { SurveyDraftInputSchema } from "@repo/contracts/survey-runtime";
import { parseSurveyDesignMarkdown, serializeSurveyDesignMarkdown } from "@repo/contracts/survey-source";
import type { MessageKey, MessageParams } from "@/lib/i18n/messages";
import { displaySurveyDiagnostic } from "./display-diagnostic";

type Translate = (key: MessageKey, params?: MessageParams) => string;
type Issue = { line: number; message: string; column?: number; warning?: boolean };
type TableError = { line: number; key: MessageKey; params?: MessageParams };
const types = new Map<string, SurveyQuestionType>([
  ["单选", "single"], ["单选题", "single"], ["single", "single"],
  ["多选", "multi"], ["多选题", "multi"], ["multi", "multi"],
  ["下拉", "dropdown"], ["下拉选择", "dropdown"], ["dropdown", "dropdown"],
  ["单行", "short"], ["单行文本", "short"], ["short", "short"],
  ["问答", "open"], ["多行文本", "open"], ["open", "open"],
  ["数字", "number"], ["number", "number"],
]);
const required = ["是", "必答", "yes", "true", "1"];
const optional = ["否", "选答", "no", "false", "0"];
const maxQuestions = SurveyDraftInputSchema.shape.questions._def.maxLength?.value;

/** Table cells are literal values. Reject ambiguous rows rather than interpreting a cell as syntax. */
export function compileImportRows(value: string, title: string) {
  const errors: TableError[] = [];
  const rows: string[] = [];
  const lines = value.replace(/^\uFEFF/, "").split(/\r\n?|\n/);
  for (const [i, input] of lines.entries()) {
    if (!input.trim()) continue;
    const line = i + 1;
    const cells = input.split("\t").map(s => s.trim());
    const [name, flag, prompt, ...options] = cells;
    const key = name?.toLowerCase() ?? "";
    if (rows.length === 0 && !errors.length && ["题型", "type"].includes(key)
        && ["必答", "required"].includes(flag?.toLowerCase() ?? "")) continue;
    const type = types.get(key);
    const answer = flag?.toLowerCase() ?? "";
    while (options.length && !options.at(-1)) options.pop();
    if (maxQuestions !== undefined && rows.length >= maxQuestions) {
      errors.push({ line, key: "survey.import.tooMany", params: { count: maxQuestions } });
      break;
    }
    if (!type) errors.push({ line, key: "survey.import.invalidType" });
    else if (!required.includes(answer) && !optional.includes(answer)) errors.push({ line, key: "survey.import.invalidRequired" });
    else if (!prompt || /^(?:[-#>]|\x60{3})/.test(prompt) || cells.some(cell => cell.startsWith('"') && !cell.endsWith('"'))) {
      errors.push({ line, key: "survey.import.invalidPrompt" });
    } else if ((["single", "multi", "dropdown"].includes(type) ? options.length < 2 : options.length > 0) || options.some(v => !v)) {
      errors.push({ line, key: "survey.import.invalidOptions" });
    } else {
      rows.push([`## q${rows.length + 1} [${type}${required.includes(answer) ? ", required" : ""}]`, prompt, ...options.map(v => "- " + v)].join("\n"));
    }
    if (errors.length >= 20) break;
  }
  if (!errors.length && !rows.length) errors.push({ line: 1, key: "survey.import.empty" });
  return { errors, markdown: errors.length ? "" : [`# ${title}`, ...rows].join("\n\n") + "\n" };
}

const normalize = (value: string) => value.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();

export function reviewImport(source: string, t: Translate) {
  const parsed = parseSurveyDesignMarkdown(source);
  const issues: Issue[] = [];
  const lines = source.split(/\r?\n/);
  if (!parsed.ok) {
    for (const diagnostic of parsed.diagnostics) {
      issues.push({ line: diagnostic.line, column: diagnostic.column, message: displaySurveyDiagnostic(diagnostic.message, t) });
    }
    return { issues, parsed };
  }
  const { draft, sourceRanges } = parsed;
  if (!draft.questions.some(q => !isSurveyPageElement(q))) issues.push({ line: 1, message: t("survey.import.empty") });
  const result = SurveyDraftInputSchema.safeParse(draft);
  if (!result.success) {
    for (const problem of result.error.issues) {
      const item = problem.path[0] === "questions" && typeof problem.path[1] === "number" ? draft.questions[problem.path[1]] : null;
      issues.push({ line: item ? sourceRanges[item.id]!.line : 1, message: t("survey.import.invalidLimits") });
    }
  }
  // The contract skips quoted content and indented bullets. Surface these before canonicalization.
  let fenced = false;
  let inQuestion = false;
  let title = false;
  for (const [index, text] of lines.entries()) {
    if (/^\x60{3}survey-(question|tags)\s*$/.test(text)) { fenced = true; continue; }
    if (fenced && /^\x60{3}\s*$/.test(text)) { fenced = false; continue; }
    if (fenced || !text.trim()) continue;
    if (/^##\s+/.test(text)) { inQuestion = true; continue; }
    if (!title && /^#\s+\S/.test(text)) { title = true; continue; }
    if (!inQuestion || /^\s*>/.test(text) || (/^\s*-/.test(text) && !/^-\s+\S/.test(text))) {
      issues.push({ line: index + 1, message: t("survey.import.dropped") });
    }
  }
  const prompts = new Map<string, number>();
  draft.questions.forEach((q, i) => {
    if (isSurveyPageElement(q)) return;
    const line = sourceRanges[q.id]!.line;
    const index = i + 1;
    const prompt = normalize(q.title);
    const first = prompts.get(prompt);
    if (first) issues.push({ line, message: t("survey.import.duplicatePrompt", { first, index }), warning: true });
    else prompts.set(prompt, index);
    const options = new Map<string, number>();
    q.options.forEach((value, n) => {
      const option = normalize(value);
      const earlier = options.get(option);
      if (earlier) issues.push({ line, message: t("survey.import.duplicateOption", { first: earlier, index, option: n + 1 }) });
      else options.set(option, n + 1);
    });
  });
  // A canonical source is written after creation. Verify that operation will keep all prompts.
  if (!issues.length) {
    const roundTrip = parseSurveyDesignMarkdown(serializeSurveyDesignMarkdown(draft));
    if (!roundTrip.ok || roundTrip.draft.questions.some((q, i) => q.title !== draft.questions[i]?.title)
      || roundTrip.draft.questions.length !== draft.questions.length) {
      issues.push({ line: 1, message: t("survey.import.dropped") });
    }
  }
  return { issues, parsed };
}

export function jumpToImportLine(editor: HTMLTextAreaElement, line: number) {
  const lines = editor.value.split("\n");
  const row = Math.min(Math.max(1, line), lines.length);
  const offset = lines.slice(0, row - 1).reduce((n, text) => n + text.length + 1, 0);
  editor.focus();
  editor.setSelectionRange(offset, offset + lines[row - 1]!.length);
  const height = Number.parseFloat(getComputedStyle(editor).lineHeight) || 20;
  editor.scrollTop = Math.max(0, (row - 1) * height - editor.clientHeight / 3);
  editor.scrollIntoView?.({ block: "nearest" });
}
