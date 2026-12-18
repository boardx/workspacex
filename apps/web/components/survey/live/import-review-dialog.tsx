"use client";

import * as React from "react";
import type { SurveyMarkdownProposal } from "@repo/contracts/survey-markdown-proposal";
import { isSurveyPageElement, validateSurveyQuestion, type SurveyWorkflowQuestion } from "@repo/contracts/survey-question-types";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { ProposalIterations, type Iterations } from "./proposal-iterations";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/lib/i18n/provider";
import { displaySurveyDiagnostic } from "@/lib/survey/display-diagnostic";
import { jumpToImportLine, reviewImport } from "@/lib/survey/import-review";
import { surveyQuestionPages } from "@/lib/survey/question-pages";
import { surveyQuestionTypeLabel } from "@/lib/survey/question-display";
import type { SurveyCreationDraft } from "@/lib/survey/creation-draft";

export type ImportProgress = "created" | "saved" | "changed";
function Preview({ questions, locate }: {
  questions: SurveyWorkflowQuestion[]; locate: (id: string) => void;
}) {
  const { t } = useI18n();
  const [search, setSearch] = React.useState("");
  const term = search.trim().toLowerCase();
  const answerable = questions.filter(q => !isSurveyPageElement(q));
  const visible = questions.filter(q => !term || [q.order.toString(), q.id, q.title, ...q.options]
    .some(text => text.toLowerCase().includes(term)));
  return <>
    <p className="text-13 text-muted-foreground">{t("survey.import.summary", {
      total: answerable.length, required: answerable.filter(q => q.required).length,
      pages: surveyQuestionPages(questions).length,
    })}</p>
    <Input type="search" aria-label={t("survey.import.search")} placeholder={t("survey.import.searchHint")}
      value={search} onChange={event => setSearch(event.target.value)} />
    <div className="max-h-[38vh] divide-y divide-border overflow-auto pr-1">
      {!visible.length && <p role="status" className="py-3 text-13 text-muted-foreground">{t("survey.design.noMatches")}</p>}
      {visible.map(q => <article key={q.id} className="space-y-1 break-words py-3">
        <div className="flex flex-wrap items-center justify-between gap-1 text-12 text-muted-foreground">
          <span>{surveyQuestionTypeLabel(q.type, t)}{!isSurveyPageElement(q) && <> · {t(q.required ? "survey.design.required" : "survey.import.optional")}</>}</span>
          <button type="button" className="min-h-7 text-primary underline" onClick={() => locate(q.id)}>
            {t("survey.import.locate", { index: q.order })}
          </button>
        </div>
        <h3 className="text-14 font-medium">{q.order}. {q.title}</h3>
        {!!q.options.length && <ol className="list-inside list-decimal text-13 text-muted-foreground">
          {q.options.map((option, index) => <li key={index}>{option}</li>)}
        </ol>}
        {!!(q.config?.visibleWhen?.length || q.config?.jumpTo?.length) && <p className="text-12 text-muted-foreground">
          {t("survey.import.rules", { conditions: q.config?.visibleWhen?.length ?? 0, jumps: q.config?.jumpTo?.length ?? 0 })}
        </p>}
      </article>)}
    </div>
  </>;
}

export function ImportReviewDialog({
  proposal, destination, markdown, onChange, original, onClose, applying, onApply, error, progress, storageFailed, iterations,
}: {
  proposal: SurveyMarkdownProposal | null;
  iterations?: Iterations;
  destination?: SurveyCreationDraft;
  markdown: string;
  original: string;
  onChange: (value: string) => void;
  onClose: () => void;
  applying: boolean;
  onApply: () => void;
  error?: string;
  progress?: ImportProgress;
  storageFailed: boolean;
}) {
  const { t, locale } = useI18n();
  const editor = React.useRef<HTMLTextAreaElement>(null);
  const [beforeRestore, setBeforeRestore] = React.useState<string>();
  const preview = React.useRef<HTMLElement>(null);
  const { issues, parsed } = React.useMemo(() => {
    const review = reviewImport(markdown, t);
    const { parsed } = review;
    // Preserve the generator's question-specific constraints after manual edits.
    if (parsed.ok && !review.issues.some(issue => !issue.warning)) {
      for (const question of parsed.draft.questions) {
        const line = parsed.sourceRanges[question.id]!.line;
        for (const error of validateSurveyQuestion(question)) {
          review.issues.push({ line, message: displaySurveyDiagnostic(error, t) });
        }
      }
    }
    return review;
  }, [markdown, t]);
  const blocking = !parsed.ok || issues.some(issue => !issue.warning);
  const version = iterations?.active.number;
  const generating = iterations?.busy ?? false;
  React.useEffect(() => { setBeforeRestore(undefined); }, [version]);
  const locked = generating || applying || progress === "saved" || progress === "changed";
  const locate = (line: number) => { if (editor.current) jumpToImportLine(editor.current, line); };
  const sourceEditor = (
        <div className="min-w-0 space-y-2">
          <textarea ref={editor} aria-label={t(proposal ? "survey.import.markdown" : "survey.import.localSource")}
            readOnly={locked} value={markdown} wrap="off" aria-invalid={blocking}
            onChange={event => { setBeforeRestore(undefined); onChange(event.target.value); }}
            className={`w-full min-w-0 rounded-md border border-border bg-background p-3 font-mono text-13 leading-5 ${iterations ? "h-28" : "h-[32vh] min-h-44 md:h-[44vh]"}`} />
          {!locked && (markdown !== original || beforeRestore !== undefined) &&
            <Button variant="outline" size="sm" type="button" onClick={() => {
              if (beforeRestore !== undefined) { onChange(beforeRestore); setBeforeRestore(undefined); }
              else { setBeforeRestore(markdown); onChange(original); }
            }}>{t(beforeRestore === undefined ? "survey.import.restore" : "survey.import.undoRestore")}</Button>}
        </div>
  );
  return <Dialog open onOpenChange={open => { if (!open && !applying) onClose(); }}>
    <DialogContent hideClose={applying} className="max-h-[94dvh] max-w-6xl gap-0 p-0">
      <header className="space-y-1 border-b border-border px-4 py-3 pr-12 sm:pl-6">
        <DialogTitle>{t(proposal ? "survey.import.previewTitle" : "survey.import.localReview")}</DialogTitle>
        <DialogDescription>{t(proposal ? "survey.import.previewDescription" : "survey.import.localReviewHint")}</DialogDescription>
      </header>
      <div className="survey-scrollbar min-h-0 space-y-4 overflow-y-auto p-4 sm:px-6">
      {destination && <section aria-label={t("survey.import.destination")} className="min-w-0 space-y-1 rounded-md bg-muted p-3 text-13">
        <div className="flex flex-wrap items-center gap-2">
          <span>{t("survey.import.destination")}</span>
          <strong className="min-w-0 break-words">{destination.name}</strong>
          <span>{t(destination.anonymity === "identified" ? "survey.public.identified" : "survey.public.anonymous")}</span>
          {destination.tags.map(tag => <span className="break-all rounded-md bg-background px-2 py-1 text-12" key={tag}>{tag}</span>)}
        </div>
        {parsed.ok && (parsed.draft.title !== destination.name ||
          JSON.stringify(parsed.draft.tags ?? []) !== JSON.stringify(destination.tags)) &&
          <p className="text-12 text-muted-foreground">{t("survey.import.overrides")}</p>}
      </section>}
      <div className={`grid min-w-0 grid-cols-1 gap-5 ${iterations ? "md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]" : "md:grid-cols-2"}`}>
        {iterations ? <fieldset className="min-w-0" disabled={applying}><ProposalIterations {...iterations}/></fieldset> : sourceEditor}
        <section ref={preview} tabIndex={-1} aria-label={t("survey.import.questionPreview")} className="min-w-0 space-y-2 break-words focus-visible:ring-2 focus-visible:ring-ring">
          {!!issues.length && <div role={blocking ? "alert" : "status"} className="max-h-44 space-y-1 overflow-auto text-13">
            {issues.map((issue, index) => <button type="button" key={index}
              className={`block w-full rounded-md border p-2 text-left ${issue.warning ? "border-warning/50" : "border-destructive/30 text-destructive"}`}
              onClick={() => locate(issue.line)}>
              <span className="underline">{t("survey.import.line", { line: issue.line, column: issue.column ?? 1 })}</span>{" "}
              {issue.message}
            </button>)}
          </div>}
          {parsed.ok && <>
            <h2 className="text-16 font-semibold">{parsed.draft.title}</h2>
            <Preview key={version} questions={parsed.draft.questions} locate={id => locate(parsed.sourceRanges[id]!.line)} />
          </>}
          {iterations && <>
            <div className="flex flex-wrap justify-between gap-1 border-t border-border pt-2 text-12 text-muted-foreground">
              <span>{t("survey.import.markdown")}</span>
              {proposal && <span className="break-all">{proposal.execution.provider} / {proposal.execution.modelId} · {t("survey.import.source", { kind: proposal.source.kind })}</span>}
            </div>
            {sourceEditor}
          </>}
        </section>
      </div>
      {storageFailed && <p role="status" className="text-13">{t("survey.import.storageFailed")}</p>}
      {progress && <p role="status" className="text-13">{t(`survey.import.${progress}`)}</p>}
      </div>
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-border px-4 py-3 sm:px-6">
        {error && <p role="alert" className="w-full break-words text-13 text-destructive">{error}</p>}
        {version && <>
          <span aria-live="polite" className="mr-auto hidden text-13 text-muted-foreground md:inline">{locale === "en" ? `Version ${version}` : `第 ${version} 版`}</span>
          <Button size="sm" variant="ghost" className="mr-auto md:hidden" onClick={() => {
            preview.current?.focus();
            preview.current?.scrollIntoView?.({ block: "start" });
          }}>{locale === "en" ? "Preview" : "查看题目"}</Button>
        </>}
        <Button variant="outline" disabled={applying} onClick={onClose}>{t("survey.import.backInput")}</Button>
        <Button variant="primary" disabled={blocking || applying || generating || progress === "changed"} onClick={onApply}>
          {t(applying ? "survey.import.applying" : progress === "saved" ? "survey.import.relink" : "survey.import.apply")}
        </Button>
      </div>
    </DialogContent>
  </Dialog>;
}
