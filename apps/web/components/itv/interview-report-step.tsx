"use client";
import { useI18n } from "@/lib/i18n/provider";
import * as React from "react";
import { interviewMarkdown } from "@repo/contracts";
import { InterviewReportSources } from "./interview-report-sources";
import { InterviewReportMarkdown } from "./interview-report-markdown";
import { Button } from "@/components/ui/button";
import { WorkflowActionButton as ActionButton } from "@/components/research-studio/research-workflow-actions";
import { ReportFileActions } from "@/components/report-files/report-file-actions";
import { isLocalOrGuestInterviewId, type InterviewMarkdownEnvelope } from "@/lib/itv-guest-runtime";
import { InterviewStepHeader, InterviewStepActions } from "./interview-step-header";
import { researchWorkspaceStyle } from "@/components/research-studio/research-workspace-style";
import { distillModuleInsightsToBrain } from "@/lib/kg-cross-module-distill";
import { useOptionalSession } from "@/components/session/session-provider";

/** The document is the sole body source; evidence remains server-controlled metadata. */
export function InterviewReportStep({ interviewId, revisionId, reportStatus, document, sourceDocuments = [], expertsDocument, shareUrl, actions: extraActions }: {
  readonly interviewId?: string;
  readonly revisionId?: string | null;
  readonly document: interviewMarkdown.InterviewMarkdownDocument;
  readonly sourceDocuments?: readonly interviewMarkdown.InterviewMarkdownDocument[];
  readonly expertsDocument?: interviewMarkdown.InterviewMarkdownDocument;
  readonly execution?: InterviewMarkdownEnvelope["execution"];
  readonly legacySelectedExpertIds?: readonly string[];
  readonly legacyRuns?: readonly Readonly<{ expertId: string; status: string }>[];
  readonly reportStatus?: InterviewMarkdownEnvelope["states"][number]["status"];
  readonly shareUrl?: string;
  readonly actions?: React.ReactNode;
}) {
  const { t, locale } = useI18n();
  const sessionToken = useOptionalSession()?.session?.sessionToken ?? null;
  const projection = interviewMarkdown.parseInterviewMarkdown(document);
  const selectedExperts = expertsDocument ? interviewMarkdown.projectInterviewMarkdownExperts(expertsDocument) : [];
  const [shareResult, setShareResult] = React.useState<{ url: string; status: "copied" | "failed" } | null>(null);
  const [copiedMd, setCopiedMd] = React.useState(false);
  const [distilling, setDistilling] = React.useState(false);
  const [distilledCount, setDistilledCount] = React.useState<number | null>(null);
  const shareStatus = shareResult?.url === shareUrl ? shareResult?.status : null;
  const [tocExpanded, setTocExpanded] = React.useState(false);
  const isLocalReport = Boolean(interviewId && isLocalOrGuestInterviewId(interviewId));
  async function share() {
    if (!shareUrl) return;
    try { await navigator.clipboard.writeText(new URL(shareUrl, window.location.origin).href); setShareResult({ url: shareUrl, status: "copied" }); }
    catch { setShareResult({ url: shareUrl, status: "failed" }); }
  }
  async function copyMarkdown() {
    try {
      await navigator.clipboard?.writeText(document.markdown);
      setCopiedMd(true);
      setTimeout(() => setCopiedMd(false), 2000);
    } catch {
      setCopiedMd(false);
    }
  }
  function downloadMarkdown() {
    const link = window.document.createElement("a");
    link.href = URL.createObjectURL(new Blob([document.markdown], { type: "text/markdown;charset=utf-8" }));
    link.download = `${(projection.headings[0]?.text || "interview-report").replace(/[\\/:*?"<>|]/g, "-").slice(0, 80)}.md`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  }
  return <div data-testid="itv-source-report">
    <InterviewStepHeader title={t("itv.report.title")} />

    <div className={researchWorkspaceStyle.report}>
      {projection.headings.length > 0 && <nav aria-label={t("itv.report.contentsAria")} className="min-w-0 border-b border-border pb-5 print:hidden xl:sticky xl:top-52 xl:max-h-[calc(100dvh-14rem)] xl:overflow-y-auto xl:border-b-0 xl:border-r xl:pr-5"><div className="mb-4 flex items-center justify-between gap-2"><h3 className="text-sm font-semibold">{t("itv.report.contents")}</h3><Button variant="ghost" size="sm" className="xl:hidden" aria-expanded={tocExpanded} aria-controls="itv-report-toc" onClick={() => setTocExpanded((value) => !value)}>{tocExpanded ? t("itv.report.collapse") : t("itv.report.expand")}</Button></div><ol id="itv-report-toc" className={`space-y-2 ${tocExpanded ? "block" : "hidden"} xl:block`}>{projection.headings.map((heading) => <li key={heading.id}><a className="block break-words text-xs leading-relaxed text-muted-foreground transition-colors hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring" href={`#${heading.id}`}>{heading.text}</a></li>)}</ol></nav>}
      <article id="itv-source-report-print" className={projection.headings.length ? "min-w-0" : "col-span-full min-w-0"}>
        <p data-testid="itv-report-print-version" className="hidden print:block mb-4 break-all text-sm">{t("itv.report.version", { version: document.version, hash: document.contentHash })}</p>
        <div data-testid="itv-report-print-provenance" className="hidden print:block mb-4 text-sm">
          {document.evidenceMode === "simulated" && <p>{t("itv.report.simulated")}</p>}
          <p>{t("itv.report.unapproved")}</p>
        </div>
        <InterviewReportMarkdown document={document} markdown={document.markdown} testId="itv-source-report-markdown" longForm />
        <InterviewReportSources report={document} sources={sourceDocuments} experts={selectedExperts} />

      </article>
    </div>
    <InterviewStepActions>
      {interviewId && !isLocalReport ? <ReportFileActions key={JSON.stringify([revisionId, document.documentId, document.version, document.contentHash])} source={{ kind: "interview", id: interviewId, reportVersion: document.version, reportHash: document.contentHash }} disabled={!['draft', 'confirmed', 'completed'].includes(reportStatus ?? '')} /> : interviewId ? <>
        <ActionButton variant="outline" data-testid="itv-report-copy-markdown" onClick={() => void copyMarkdown()}>
          {copiedMd ? (locale === "en" ? "Copied Markdown" : "已复制 Markdown") : (locale === "en" ? "Copy Markdown" : "复制 Markdown")}
        </ActionButton>
        <ActionButton variant="outline" data-testid="itv-report-download-markdown" onClick={downloadMarkdown}>
          {locale === "en" ? "Export Markdown" : "导出 Markdown"}
        </ActionButton>
      </> : <p className="text-sm text-muted-foreground">{t("itv.report.unavailable")}</p>}
      {shareUrl && <ActionButton variant="outline" onClick={() => void share()}>{t("itv.report.share")}</ActionButton>}
      <ActionButton
        variant="outline"
        data-testid="itv-report-distill-brain"
        disabled={distilling || !document.markdown.trim()}
        onClick={() => {
          setDistilling(true);
          void distillModuleInsightsToBrain({
            sourceKind: "interview",
            sourceRef: interviewId ?? document.documentId,
            sourceTitle: projection.headings[0]?.text || "Interview Report",
            text: document.markdown,
            sessionToken,
          })
            .then((res) => {
              if (res.ok) setDistilledCount(res.claimsWritten);
            })
            .finally(() => setDistilling(false));
        }}
      >
        {distilling
          ? (locale === "en" ? "Saving to Brain…" : "沉淀至大脑中…")
          : distilledCount !== null
            ? (locale === "en" ? `Saved ${distilledCount} Insights to Brain` : `已沉淀 ${distilledCount} 条访谈结论至大脑`)
            : (locale === "en" ? "Save Insights to Brain" : "沉淀访谈结论至知识大脑")}
      </ActionButton>
      {extraActions}
    </InterviewStepActions>
    {shareStatus && <p role="status" className="mt-3 text-sm text-muted-foreground print:hidden">{t(shareStatus === "copied" ? "itv.report.shareCopied" : "itv.report.shareFailed")}</p>}
  </div>;
}
