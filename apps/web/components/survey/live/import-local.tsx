"use client";

import * as React from "react";
import { SURVEY_PROPOSAL_FILE_MAX_BYTES } from "@repo/contracts/survey-markdown-proposal";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/provider";
import type { MessageKey } from "@/lib/i18n/messages";
import { compileImportRows, jumpToImportLine } from "@/lib/survey/import-review";

export type ImportMode = "ai" | "table" | "direct";

export function ImportLocal({ mode, title, onReview }: {
  mode: ImportMode; title: string; onReview: (source: string) => void;
}) {
  const { t } = useI18n();
  const [table, setTable] = React.useState("");
  const [markdown, setMarkdown] = React.useState("");
  const [fileError, setFileError] = React.useState<MessageKey>();
  const [errors, setErrors] = React.useState<ReturnType<typeof compileImportRows>["errors"]>([]);
  const [reading, setReading] = React.useState(false);
  const version = React.useRef(0);
  const editor = React.useRef<HTMLTextAreaElement>(null);
  React.useEffect(() => {
    const revision = version;
    setReading(false);
    return () => { revision.current++; };
  }, [mode]);
  if (mode === "ai") return null;
  const sheet = mode === "table";
  const value = sheet ? table : markdown;
  // A UTF-16 code unit takes at most three bytes in UTF-8.
  const oversized = value.length > SURVEY_PROPOSAL_FILE_MAX_BYTES || (
    value.length * 3 > SURVEY_PROPOSAL_FILE_MAX_BYTES &&
    new TextEncoder().encode(value).byteLength > SURVEY_PROPOSAL_FILE_MAX_BYTES
  );
  function readFile(file: File) {
    const id = ++version.current;
    setFileError(undefined);
    setReading(false);
    if (!/\.(?:md|markdown)$/i.test(file.name) || file.size > SURVEY_PROPOSAL_FILE_MAX_BYTES || !file.size) {
      setFileError("survey.design.markdownFileInvalid");
      return;
    }
    setReading(true);
    const reader = new FileReader();
    reader.onload = () => {
      if (version.current !== id) return;
      setReading(false);
      try {
        const text = new TextDecoder("utf-8", { fatal: true }).decode(reader.result as ArrayBuffer);
        setMarkdown(text.replace(/\r\n?/g, "\n"));
      } catch { setFileError("survey.design.markdownFileFailed"); }
    };
    reader.onerror = () => {
      if (version.current !== id) return;
      setReading(false);
      setFileError("survey.design.markdownFileFailed");
    };
    reader.readAsArrayBuffer(file);
  }
  function review() {
    if (!sheet) { onReview(markdown); return; }
    const result = compileImportRows(table, title);
    setErrors(result.errors);
    if (!result.errors.length) onReview(result.markdown);
  }
  return <div className="min-w-0 space-y-3">
    <p className="text-13 text-muted-foreground">{t(sheet ? "survey.import.tableHint" : "survey.import.directHint")}</p>
    {sheet ? <p className="text-13 font-medium">{t("survey.import.tableFields")}</p>
      : <label className="block space-y-1 text-13 font-medium">
        <span>{t("survey.import.chooseMarkdown")}</span>
        <input className="block w-full text-13" type="file" accept=".md,.markdown,text/markdown" onChange={event => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) readFile(file);
        }} />
      </label>}
    <textarea ref={editor} wrap="off" value={value} aria-label={t(sheet ? "survey.import.tableInput" : "survey.import.directInput")}
      className="min-h-60 w-full rounded-lg border border-border bg-card p-3 font-mono text-13 leading-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      onChange={event => {
        version.current++;
        setReading(false);
        if (sheet) { setErrors([]); setTable(event.target.value); }
        else { setFileError(undefined); setMarkdown(event.target.value); }
      }} />
    {reading && <p role="status">{t("survey.import.reading")}</p>}
    {oversized && <p role="alert" className="text-13 text-destructive">{t("survey.import.tooLarge", { max: SURVEY_PROPOSAL_FILE_MAX_BYTES / 1024 })}</p>}
    {!sheet && fileError && <p role="alert" className="text-13 text-destructive">{t(fileError)}</p>}
    {sheet && !!errors.length && <div role="alert" className="space-y-1 text-13 text-destructive">
      {errors.map(issue => <button key={issue.line} type="button" className="block py-1 text-left underline"
        onClick={() => editor.current && jumpToImportLine(editor.current, issue.line)}>
        {t("survey.design.diagnosticLine", { line: issue.line, message: t(issue.key, issue.params) })}
      </button>)}
    </div>}
    <div className="flex justify-end">
      <Button type="button" disabled={reading || !value.trim() || oversized || !!(!sheet && fileError)} onClick={review}>{t("survey.import.review")}</Button>
    </div>
  </div>;
}
