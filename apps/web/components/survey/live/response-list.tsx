"use client";
import { displaySurveyRuntimeError } from "@/lib/survey/display-runtime-error";
import { surveyRuntimeMessages } from "@/lib/survey/runtime-error-copy";
import { isValidSurveyResponse } from "@repo/contracts/survey-report";
import { useI18n } from "@/lib/i18n/provider";
import * as React from "react";
import { ChartNoAxesColumn, Check, Eye, FileSpreadsheet, List, Search, SlidersHorizontal } from "lucide-react";
import { surveyResponseCsv, type SurveyCsvOptions } from "@/lib/survey/response-csv";
import {
  emptyResponseFilter, filterSurveyResponses, responseAnswers, responseFilterIssue, responseScopeChanged, responseSearchMatch,
} from "@/lib/survey/response-review";
import { CsvSettings, ResponseFilters, ResponsePagination } from "./response-tools";
import type { AnalysisBatch } from "./summary-comparisons";
import { ResponseSummary } from "./response-summary";
import { formatSurveyAnswer, isSurveyPageElement } from "@repo/contracts/survey";
import type { survey } from "@repo/contracts";
import { Button } from "@/components/ui/button";
import { guestAwareSurveyRequest as surveyRequest } from "@/lib/survey-guest-runtime";
import { downloadSurveyAttachment } from "@/lib/survey/runtime-client";
import { SurveyResponseReviewInputSchema } from "@repo/contracts/survey-runtime";
import { SurveyAttachmentMetadataSchema } from "@repo/contracts/survey";
import { surveyResponseMarkdown } from "@/lib/survey/response-markdown";
import { Input } from "@/components/ui/input";

export { filterSurveyResponses };

function downloadFile(contents: string, format: "csv" | "markdown") {
  const url = URL.createObjectURL(new Blob([contents], { type: `text/${format};charset=utf-8` }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = format === "csv" ? "survey-responses.csv" : "survey-responses.md";
  document.body.appendChild(anchor);
  try {
    anchor.click();
  } finally {
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export function LiveResponseList({
  surveyId,
  anonymity = "anonymous",
  readOnly = false,
  responses,
  questions,
  previousBatch,
  onReview,
  onAnalysis,
  busy,
}: {
  surveyId?: string;
  anonymity?: "anonymous" | "identified";
  readOnly?: boolean;
  responses: survey.SurveyResponse[];
  questions: survey.SurveyWorkflowQuestion[];
  previousBatch?: AnalysisBatch;
  onReview: (id: string, quality: "normal" | "review") => void;
  onAnalysis?: (id: string, analysis: "included" | "excluded", reason?: string) => void;
  busy: boolean;
}) {
  const { t, locale } = useI18n();
  const [downloadError, setDownloadError] = React.useState<{ responseId: string; attachmentId?: string; error: Error | string } | null>(null);
  const hasMultipleAttachmentQuestions = questions.filter(question => question.type === "file" || question.type === "signature").length > 1;
  const [downloading, setDownloading] = React.useState<string | null>(null);
  const [summary, setSummary] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [quality, setQuality] = React.useState("all");
  const [page, setPage] = React.useState(0);
  const [pageSize, setPageSize] = React.useState(10);
  const [filter, setFilter] = React.useState(emptyResponseFilter);
  const [csvOptions, setCsvOptions] = React.useState<SurveyCsvOptions>({ wide: false });
  const [panel, setPanel] = React.useState<"filters" | "csv" | null>(null);
  const filterIssue = responseFilterIssue(filter);
  const filterActive = filter.order !== emptyResponseFilter.order || responseScopeChanged(filter, emptyResponseFilter);
  const [selected, setSelected] = React.useState<string | null>(null);
  const [selectedIds, setSelectedIds] = React.useState<string[]>([]);
  const [exclusionReason, setExclusionReason] = React.useState("");
  const excluded = responses.filter((r) => r.analysis === "excluded").length;
  const normal = responses.filter(isValidSurveyResponse).length;
  const review = responses.filter((r) => r.quality === "review" && r.analysis !== "excluded").length;
  const searchTerm = query.trim().toLocaleLowerCase();
  const questionById = React.useMemo(
    () => new Map(questions.map((question) => [question.id, question])),
    [questions],
  );
  const filtered = React.useMemo(
    () => filterSurveyResponses(responses, questionById, searchTerm, quality, anonymity === "identified", filter),
    [responses, questionById, searchTerm, quality, anonymity, filter],
  );
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const actualPage = Math.min(page, pages - 1);
  React.useEffect(() => {
    if (page !== actualPage) setPage(actualPage);
  }, [actualPage, page]);
  const visibleRows = filtered.slice(actualPage * pageSize, (actualPage + 1) * pageSize);
  const checked = React.useMemo(() => new Set(selectedIds), [selectedIds]);
  const exportRows = React.useMemo(
    () => checked.size ? filtered.filter(response => checked.has(response.id)) : filtered,
    [filtered, checked],
  );
  const item = visibleRows.find((r) => r.id === selected);
  const itemView = React.useMemo(() => item ? responseAnswers(item, questions) : null, [item, questions]);
  React.useEffect(() => {
    if (selected && !item) {
      setSelected(null);
      setExclusionReason("");
    }
  }, [item, selected]);
  React.useEffect(() => {
    if (item?.analysis === "excluded") setExclusionReason("");
  }, [item?.analysis]);
  const selectedIndex = filtered.findIndex((r) => r.id === selected);
  const detailsTitle = React.useRef<HTMLHeadingElement>(null);
  const focusDetails = React.useRef(false);
  React.useEffect(() => {
    if (focusDetails.current) {
      detailsTitle.current?.focus();
      focusDetails.current = false;
    }
  }, [selected]);
  const selectedRowAction = React.useRef<HTMLButtonElement>(null);
  const selectResponse = (id: string) => {
    const index = filtered.findIndex(response => response.id === id);
    if (index < 0) return;
    focusDetails.current = true;
    setPage(Math.floor(index / pageSize));
    setExclusionReason("");
    setSelected(id);
  };
  const selectedOnPage = visibleRows.filter(response => checked.has(response.id)).length;
  const [exporting, setExporting] = React.useState(false);
  const exportResponses = async (format: "csv" | "markdown") => {
    setExporting(true);
    setDownloadError(null);
    try {
      if (format === "csv") {
        downloadFile(surveyResponseCsv(exportRows, questions, anonymity, csvOptions), format);
        return;
      }
      const markdown = await surveyResponseMarkdown(exportRows, questions, (responseId, id) => {
        if (!surveyId) throw new Error(surveyRuntimeMessages.attachmentAccess);
        return surveyRequest(`/surveys/${encodeURIComponent(surveyId)}/responses/${encodeURIComponent(responseId)}/attachments/${encodeURIComponent(id)}/metadata`, {}, SurveyAttachmentMetadataSchema);
      });
      downloadFile(markdown, format);
    } catch (error) {
      setDownloadError({ responseId: "export", error: error instanceof Error ? error : surveyRuntimeMessages.attachmentFallback });
    } finally {
      setExporting(false);
    }
  };
  const exportDisabled = busy || exporting || !exportRows.length;
  return (
    <section aria-label={summary ? undefined : t("survey.results.responseList")} data-testid="survey-response-review-layout" className="grid grid-cols-1 items-start gap-4 p-3 sm:p-5 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <div className="flex flex-wrap items-center justify-between gap-3 xl:col-span-2">
        <h2 className="text-18 font-semibold">{t("survey.results.responseCount", { count: responses.length })}</h2>
        <div className="inline-flex rounded-control bg-muted p-1">
          <Button size="sm" aria-pressed={!summary} variant={summary ? "ghost" : "outline"} onClick={() => setSummary(false)}>
            <List aria-hidden size={16} />{t("survey.results.detailView")}
          </Button>
          <Button size="sm" aria-pressed={summary} variant={summary ? "outline" : "ghost"} onClick={() => setSummary(true)}>
            <ChartNoAxesColumn aria-hidden size={16} />{t("survey.results.byQuestion")}
          </Button>
        </div>
      </div>
      {readOnly && <p className="text-13 text-muted-foreground xl:col-span-2">{t("survey.results.readOnlyBatch")}</p>}
      {summary ? <ResponseSummary questions={questions} responses={responses} valid={normal} previousBatch={previousBatch} /> : (
        <>
          <div className={`min-w-0 space-y-4 rounded-card border border-border bg-card p-3 sm:p-5 ${item ? "" : "xl:col-span-2"}`}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div role="group" aria-label={t("survey.results.responseGroups")} className="flex flex-wrap gap-2">
                {([['all', t("survey.results.allCount", { count: responses.length })], ['normal', t("survey.results.validCount", { count: normal })], ['review', t("survey.results.reviewCount", { count: review })], ['excluded', t("survey.results.excludedCount", { count: excluded })]] as const).map(([value, label]) =>
                  <Button key={value} size="sm" variant={quality === value ? 'primary' : 'outline'} aria-pressed={quality === value}
                    onClick={() => {
                      if (quality !== value) setSelectedIds([]);
                      setQuality(value);
                      setPage(0);
                    }}>{label}</Button>
                )}
              </div>
              <div className="flex w-full min-w-0 flex-wrap items-center gap-2 sm:max-w-lg">
                <div className="relative min-w-0 flex-1">
                  <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" size={15} />
                  <Input
                    aria-label={t("survey.results.searchResponses")}
                    placeholder={t("survey.results.searchPlaceholder")}
                    className="pl-9"
                    value={query}
                    onChange={(e) => {
                      setQuery(e.target.value);
                      setSelectedIds([]);
                      setPage(0);
                    }}
                  />
                </div>
                <Button variant={filterActive ? "secondary" : "outline"} size="sm" aria-expanded={panel === "filters"}
                  onClick={() => setPanel(panel === "filters" ? null : "filters")}>
                  <SlidersHorizontal size={14} aria-hidden />{t("survey.results.filterTools")}
                </Button>
              </div>
            </div>
            {panel === "filters" && <ResponseFilters questions={questions} value={filter} onChange={next => {
              if (responseScopeChanged(filter, next)) setSelectedIds([]);
              setPage(0);
              setFilter(next);
            }} />}
            {filterIssue && <p role="alert" className="text-12 text-destructive">{t(filterIssue)}</p>}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-12 text-muted-foreground">
                {filterActive && <span>{t("survey.results.filterActive")} · </span>}
                <span>{checked.size
                  ? t("survey.results.exportChecked", { total: filtered.length, count: exportRows.length })
                  : t("survey.results.exportRange", { count: exportRows.length })}</span>
              </p>
              <div className="flex flex-wrap gap-2">
                <Button variant="ghost" size="sm" aria-expanded={panel === "csv"} onClick={() => setPanel(panel === "csv" ? null : "csv")}>
                  {t("survey.results.csvSettings")}
                  {(csvOptions.wide || csvOptions.questionIds) && <Check aria-hidden size={14} />}
                </Button>
                <Button variant="outline" size="sm" disabled={exportDisabled} onClick={() => void exportResponses("markdown")}>
                  {selectedIds.length ? t("survey.results.exportSelected") : t("survey.results.exportMarkdown")}
                </Button>
                <Button variant="outline" size="sm" disabled={exportDisabled} onClick={() => void exportResponses("csv")}>
                  <FileSpreadsheet aria-hidden size={15} />
                  {selectedIds.length ? t("survey.results.exportSelectedCsv") : t("survey.results.exportCsv")}
                </Button>
              </div>
            </div>
            {checked.size > exportRows.length && (
              <p role="status" className="text-12 text-warning">
                {t("survey.results.selectionChanged", { count: checked.size - exportRows.length })}
              </p>
            )}
            {panel === "csv" && <CsvSettings questions={questions} anonymity={anonymity} value={csvOptions} onChange={setCsvOptions} />}
            <div className="space-y-1 text-12 text-muted-foreground">
              <p>{t(anonymity === "identified" ? "survey.results.identifiedCsv" : "survey.results.anonymousCsv")}</p>
              <p>{t("survey.results.markdownPrivacy")}</p>
            </div>
            {downloadError?.responseId === "export" && <p role="alert">{displaySurveyRuntimeError(downloadError.error,t,locale)}</p>}
            <div className="overflow-auto rounded-control border border-border">
              <table className="w-full text-left text-12 tabular-nums">
                <thead>
                  <tr className="border-b border-border bg-muted text-muted-foreground">
                    <th className="w-12 px-1 text-center"><input type="checkbox" aria-label={t("survey.results.selectPage")} disabled={!visibleRows.length} checked={visibleRows.length > 0 && selectedOnPage === visibleRows.length}
                      ref={node => { if (node) node.indeterminate = selectedOnPage > 0 && selectedOnPage < visibleRows.length; }}
                      onChange={(event) => setSelectedIds((current) => event.target.checked
                        ? [...new Set([...current, ...visibleRows.map((response) => response.id)])]
                        : current.filter((id) => !visibleRows.some((response) => response.id === id)))} /></th>
                    <th className="hidden p-3 sm:table-cell">{t("survey.results.id")}</th>
                    <th>{t("survey.results.submittedAt")}</th>
                    <th className="hidden sm:table-cell">{t("survey.results.duration")}</th>
                    <th>{t("survey.results.quality")}</th>
                    <th className="py-3 pr-2 text-right">{t("survey.results.actions")}</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleRows.map((r) => {
                    const match = searchTerm ? responseSearchMatch(r, questionById, searchTerm, anonymity === "identified",
                      responseAnswers(r, questions).answers) : null;
                    return <React.Fragment key={r.id}>
                      <tr className={`border-b border-border last:border-0 transition-colors hover:bg-muted motion-reduce:transition-none ${checked.has(r.id) ? 'bg-accent' : selected === r.id ? 'bg-muted' : ''}`}>
                        <td className="p-1 text-center"><label className="inline-flex size-10 cursor-pointer items-center justify-center"><input type="checkbox" aria-label={t("survey.results.selectResponse", { id: r.id })} checked={checked.has(r.id)} onChange={(event) => setSelectedIds((current) => event.target.checked ? [...new Set([...current, r.id])] : current.filter((id) => id !== r.id))} /></label></td>
                        <td className="hidden p-3 font-mono sm:table-cell">{r.id.slice(0, 12)}</td>
                        <td className="pr-2">
                          <span className="block break-all font-mono sm:hidden">{r.id.slice(0, 12)}</span>
                          <time dateTime={r.submittedAt}>{new Date(r.submittedAt).toLocaleString(locale)}</time>
                        </td>
                        <td className="hidden sm:table-cell">{t("survey.results.seconds", { count: r.durationSeconds })}</td>
                        <td className="pr-2">{r.analysis === "excluded" ? t("survey.results.excluded") : r.quality === "normal" ? t("survey.results.valid") : t("survey.results.review")}</td>
                        <td className="pr-2 text-right">
                          <Button
                            size="xs"
                            className="size-11 sm:h-6 sm:w-auto sm:min-h-0"
                            aria-label={t("survey.results.viewResponse")}
                            variant="outline"
                            ref={selected === r.id ? selectedRowAction : undefined}
                            onClick={() => {
                              if (r.id === selected) detailsTitle.current?.focus();
                              else { focusDetails.current = true; selectResponse(r.id); }
                            }}
                          >
                            <Eye aria-hidden className="sm:hidden" size={16} />
                            <span className="hidden sm:inline">{t("survey.results.viewResponse")}</span>
                          </Button>
                        </td>
                      </tr>
                      {match && <tr className="border-b border-border last:border-0">
                        <td colSpan={6} className="px-3 py-2 text-muted-foreground">
                          <div className="break-words [overflow-wrap:anywhere]">
                            <span className="font-medium">{match.label || t("survey.results.submitter")}</span>
                            {" · "}{match.before}<mark className="rounded-control bg-accent text-accent-foreground">{match.hit}</mark>{match.after}
                          </div>
                        </td>
                      </tr>}
                    </React.Fragment>;
                  })}
                </tbody>
              </table>
            </div>
            {filtered.length === 0 && (
              <p className="py-12 text-center text-muted-foreground">{t("survey.results.noMatches")}</p>
            )}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <p role="status" className="text-12 text-muted-foreground">{t("survey.results.selectedCount", { count: selectedIds.length ? exportRows.length : 0 })}</p>
                {filtered.length > pageSize && (!checked.size || exportRows.length < filtered.length) && (
                  <Button size="sm" variant="ghost" onClick={() => setSelectedIds(filtered.map(row => row.id))}>
                    {t("survey.results.selectMatches", { count: filtered.length })}
                  </Button>
                )}
                {selectedIds.length > 0 && (
                  <Button size="sm" variant="outline" onClick={() => setSelectedIds([])}>{t("survey.results.clearSelection")}</Button>
                )}
              </div>
              <ResponsePagination page={actualPage} pages={pages} size={pageSize} total={filtered.length}
                onPage={setPage} onSize={size => { setPage(0); setPageSize(size); }} />
            </div>
          </div>
          {item && (
            <section
              aria-label={t("survey.results.responseDetails")}
              className="min-w-0 break-words rounded-lg border border-border bg-card p-5"
            >
              <div className="flex flex-wrap justify-between gap-2">
                <h2 ref={detailsTitle} tabIndex={-1} className="text-16 font-semibold">{t("survey.results.responseDetails")}</h2>
                <div className="flex min-w-0 flex-wrap gap-2">
                  <Button size="xs" className="min-h-11 sm:min-h-0" variant="outline" aria-label={t("survey.results.previousResponse")} disabled={selectedIndex <= 0} onClick={() => selectResponse(filtered[selectedIndex - 1]!.id)}>{t("survey.results.previous")}</Button>
                  <Button size="xs" className="min-h-11 sm:min-h-0" variant="outline" aria-label={t("survey.results.nextResponse")} disabled={selectedIndex < 0 || selectedIndex >= filtered.length - 1} onClick={() => selectResponse(filtered[selectedIndex + 1]!.id)}>{t("survey.results.next")}</Button>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap justify-end gap-2">
                <div className="flex min-w-0 flex-wrap gap-2">
                  {!readOnly && <Button
                    disabled={busy}
                    variant="primary"
                    onClick={() =>
                      onReview(
                        item.id,
                        item.quality === "normal" ? "review" : "normal",
                      )
                    }
                  >
                    {item.quality === "normal" ? t("survey.results.markReview") : t("survey.results.confirmValid")}
                  </Button>}
                  {!readOnly && onAnalysis && (item.analysis === "excluded" ? (
                    <Button disabled={busy} variant="outline" onClick={() => onAnalysis(item.id, "included")}>{t("survey.results.includeAgain")}</Button>
                  ) : (
                    <Button disabled={busy || !exclusionReason.trim()} variant="outline" onClick={() => onAnalysis(item.id, "excluded", exclusionReason.trim())}>{t("survey.results.exclude")}</Button>
                  ))}
                  <Button variant="ghost" onClick={() => {
                    setExclusionReason("");
                    selectedRowAction.current?.focus();
                    setSelected(null);
                  }}>{t("survey.results.collapseDetails")}</Button>
                </div>
              </div>
              <p className="mt-3 text-12 text-muted-foreground">{t("survey.results.responseMeta", { id: item.id, date: new Date(item.submittedAt).toLocaleString(locale), seconds: item.durationSeconds })}</p>
              {anonymity === "identified" && item.submitter && (
                <p className="mt-1 text-12">{t("survey.results.submitter")} · {item.submitter}</p>
              )}
              {item.analysis === "excluded" ? (
                <p className="mt-3 text-12 text-warning">{t("survey.results.reasonPrefix", { reason: item.exclusionReason ?? t("survey.results.notFilled") })}</p>
              ) : !readOnly && onAnalysis ? (
                <label className="mt-3 grid gap-1 text-12">{t("survey.results.reasonLabel")}<Input aria-label={t("survey.results.reasonInput")} maxLength={SurveyResponseReviewInputSchema.innerType().shape.exclusionReason.unwrap().maxLength ?? undefined} value={exclusionReason} onChange={(event) => setExclusionReason(event.target.value)} placeholder={t("survey.results.reasonPlaceholder")} />
                </label>
              ) : null}
              {(item.analysisHistory?.length ?? 0) > 0 && (
                <section aria-label={t("survey.results.history")} className="mt-3 rounded-md bg-muted p-3 text-12">
                  <h3 className="font-medium">{t("survey.results.history")}</h3>
                  <ol className="mt-1 space-y-1 text-muted-foreground">
                    {item.analysisHistory!.map((entry, index) => (
                      <li key={`${entry.changedAt}-${index}`}>
                        {entry.analysis === "excluded"
                          ? t("survey.results.excludedHistory", { reason: entry.reason ?? "" })
                          : t("survey.results.includedHistory")}
                        {" · "}
                        {entry.actor}
                        {" · "}
                        {new Date(entry.changedAt).toLocaleString(locale)}
                      </li>
                    ))}
                  </ol>
                </section>
              )}
              <ol className="mt-4 space-y-4">
                {questions.filter(q => !isSurveyPageElement(q)).map((q, i) => {
                  const skipped = itemView?.visible && !itemView.visible.has(q.id);
                  const answer = itemView?.answers.get(q.id);
                  return (
                    <li key={q.id}>
                      <p className="text-12 font-medium">
                        {i + 1}. {q.title}
                      </p>
                      <p className="mt-1 whitespace-pre-wrap text-12 text-muted-foreground">
                        {skipped ? t("survey.results.skipped") : answer ? formatSurveyAnswer(q, answer) : t("survey.results.notFilled")}
                      </p>
                      {(q.type === "file" || q.type === "signature") && Array.isArray(answer) && answer.map((id, index) => {
                        const label = downloading === id ? t("survey.results.downloading") : q.type === "signature" ? t("survey.results.downloadSignature") : t("survey.results.downloadAttachment", { index: index + 1 });
                        const failed = downloadError?.responseId === item.id && downloadError.attachmentId === id;
                        return <React.Fragment key={id}>
                          <Button size="xs" variant="outline" className="mr-2 mt-2 min-h-11 sm:min-h-0" disabled={!surveyId || downloading !== null}
                            aria-label={hasMultipleAttachmentQuestions ? `${q.title} · ${label}` : undefined}
                            onClick={async () => {
                              if (!surveyId) return;
                              setDownloadError(null); setDownloading(id);
                              try { await downloadSurveyAttachment(surveyId, item.id, id); }
                              catch (error) { setDownloadError({ responseId: item.id, attachmentId: id, error: error instanceof Error ? error : surveyRuntimeMessages.attachmentFallback }); }
                              finally { setDownloading(null); }
                            }}>{label}</Button>
                          {failed && <p role="alert" className="mt-2 text-12 text-destructive">{displaySurveyRuntimeError(downloadError.error, t, locale)}</p>}
                        </React.Fragment>;
                      })}
                    </li>
                  );
                })}
              </ol>
            </section>
          )}
        </>
      )}
    </section>
  );
}
