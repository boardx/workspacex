"use client";
import { readableSummary } from "./research-reading";
import { useI18n } from "@/lib/i18n/provider";

import * as React from "react";

import { extractHostname } from "@/lib/research-source-insights";
import { ArrowUpRight, Download, ChevronDown, X } from "lucide-react";
import { WorkflowActionBar } from "./research-workflow-actions";
import { ResearchReportMenu } from "./research-report-menu";
import { research as C } from "@repo/contracts";
import { researchReferenceUrl, researchReportCharacterCount, type ReportDocument } from "@/lib/research-report-document";
import { chapterBody, ResearchReportMarkdown } from "./guided-research-report-document";

export function ResearchPrototypeReport({ document, limitations, actions, fileActions, moreActions, onRegenerate, disabled }: { document: ReportDocument; sources: number; limitations?: string; actions?: React.ReactNode; fileActions?: React.ReactNode; moreActions?: React.ReactNode; onRegenerate: () => void; disabled: boolean }) {
  const { t } = useI18n();
  const exportsPanel = React.useRef<HTMLDetailsElement>(null);
  React.useEffect(() => {
    const close = (event: PointerEvent | KeyboardEvent) => {
      const panel = exportsPanel.current;
      if (!panel?.open) return;
      if (event instanceof KeyboardEvent) {
        if (event.key !== "Escape") return;
        panel.querySelector("summary")?.focus();
      } else if (panel.contains(event.target as Node)) return;
      panel.open = false;
    };
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", close);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", close);
    };
  }, []);
  const exportLabel = React.useId();
  function navigateExports(event: React.KeyboardEvent<HTMLDetailsElement>) {
    if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(event.key) || event.altKey || event.ctrlKey || event.metaKey) return;
    const panel = event.currentTarget;
    if (!panel.contains(event.target as Node) || (event.target as Element).closest("input,select,textarea")) return;
    if (!panel.open && !event.key.startsWith("Arrow")) return;
    event.preventDefault();
    panel.open = true;
    const items = Array.from(panel.querySelectorAll<HTMLElement>("[data-formats] :is(button:enabled,a[href])"))
      .filter(item => !item.closest('[hidden],[aria-disabled="true"]') && window.getComputedStyle(item).display !== "none");
    if (!items.length) return;
    const index = items.indexOf(event.target as HTMLElement);
    const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1
      : event.key === "ArrowUp" ? (index <= 0 ? items.length - 1 : index - 1) : (index + 1) % items.length;
    items[next]?.focus();
  }
  return <div className="space-y-5" data-report-root>
    <div className="relative">    <WorkflowActionBar placement="inline" data-testid="research-report-actions"><span className="mr-auto text-sm text-muted-foreground">{t("research.node.report")}</span><ResearchReportMenu disabled={disabled} onRegenerate={onRegenerate}>{moreActions}</ResearchReportMenu>{actions}{fileActions && <details ref={exportsPanel} className="group min-w-0"
        onKeyDown={navigateExports}
        onBlur={event => {
          if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
        }}
        onToggle={event => {
          const panel = event.currentTarget;
          if (!panel.open) return;
          const bottom = Math.min(window.innerHeight, panel.closest(".research-paper")?.getBoundingClientRect().bottom ?? window.innerHeight);
          const room = bottom - panel.getBoundingClientRect().bottom - 16;
          panel.style.setProperty("--export-space", Math.max(160, room) + "px");
          if (room < 160) panel.scrollIntoView?.({ block: "center" });
        }}>
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-full bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"><Download className="size-4" aria-hidden />{t("research.report.exportMenu")}<ChevronDown className="size-4 group-open:rotate-180" aria-hidden /></summary>
      <div role="group" aria-labelledby={exportLabel} className="absolute right-0 top-full z-20 mt-2 w-full overflow-auto overscroll-contain rounded-2xl border bg-card p-2 shadow-lg sm:max-w-72"
        style={{ maxHeight: "min(60dvh, var(--export-space, 60dvh))" }}>
        <div className="sticky top-0 z-10 flex items-center justify-between border-b bg-card pl-2">
          <span id={exportLabel} className="text-sm font-medium">{t("research.export.choose")}</span>
          <button type="button" className="grid size-10 place-items-center rounded-full transition-colors hover:bg-muted"
            aria-label={t("research.export.close")} onClick={() => {
              const panel = exportsPanel.current;
              if (panel) { panel.open = false; panel.querySelector("summary")?.focus(); }
            }}><X className="size-4" aria-hidden /></button>
        </div>
        <div data-formats className="flex flex-col gap-1 pt-1 [&_button]:h-auto [&_button]:min-h-11 [&_button]:w-full [&_button]:justify-start [&_button]:whitespace-normal [&_button]:border-0 [&_button]:text-left [&_button]:shadow-none [&_div]:flex-col [&_div]:gap-1">{fileActions}</div>
      </div>
    </details>}</WorkflowActionBar></div>
    <ResearchReportArticle document={document} limitations={limitations} />
  </div>;
}

export function ResearchReportArticle({ document, limitations, stamp }: { document: ReportDocument; limitations?: string; stamp?: string }) {
  const domainId = React.useId();
  const { t, locale } = useI18n();
  const headings = document.headings ?? C.guidedResearchReportFraming({ topic: document.title, goal: document.summary, focus: document.introduction ?? "" }).headings;
  const words = React.useMemo(() => [
    document.summary, document.introduction ?? "", ...document.sections.map(section => chapterBody(section.body, section.title)), document.conclusion ?? "",
  ].reduce((count, part) => count + (part ? researchReportCharacterCount(part) : 0), 0), [document]);
  return <article data-print-research-report className="min-w-0 space-y-7 break-words" data-testid="research-report-document">
      <header className="space-y-4 border-b pb-6">
        <h2 className="text-2xl font-semibold leading-snug tracking-tight sm:text-3xl">{document.title || t("research.node.report")}</h2>
        <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted-foreground">
          <span>{t("research.report.chapters")} {document.sections.length}</span>
          <span>{t("research.report.citations")} {document.references.length}</span>
          <span>{t("research.report.characters")} {words.toLocaleString(locale)}</span>
          {stamp && <span data-testid="research-report-stamp">{stamp}</span>}
        </div>
      </header>
      {document.summary && <section id="research-report-summary" className="scroll-mt-24 space-y-4"><h3 className="text-xl font-semibold">{headings.summary}</h3><ResearchReportMarkdown text={readableSummary(document.summary)} references={document.references} /></section>}
      {document.introduction && <section id="research-report-introduction" className="scroll-mt-24 space-y-4 border-t pt-7" data-testid="research-report-introduction"><h3 className="text-xl font-semibold">{headings.introduction}</h3><ResearchReportMarkdown text={document.introduction} references={document.references} /></section>}
      {document.sections.map((section, index) => <section key={section.sectionId} id={`research-report-section-${index}`} className="scroll-mt-24 space-y-4 border-t pt-7" data-testid="research-report-chapter"><h3 className="text-xl font-semibold">{index + 1}. {section.title}</h3><ResearchReportMarkdown text={chapterBody(section.body, section.title)} references={document.references} headingPrefix={`research-report-section-${index}`} /></section>)}
      {document.conclusion && <section id="research-report-conclusion" className="scroll-mt-24 space-y-4 border-t pt-7" data-testid="research-report-conclusion"><h3 className="text-xl font-semibold">{headings.conclusion}</h3><ResearchReportMarkdown text={document.conclusion} references={document.references} /></section>}
      {!!document.references.length && <section id="research-report-references" className="scroll-mt-24 space-y-4 border-t pt-7" data-testid="research-report-references">
        <h3 className="text-xl font-semibold">{headings.references}</h3>
        <ol className="list-decimal space-y-1 pl-6 text-sm leading-6 marker:text-muted-foreground">
          {document.references.map(reference => {
            const domain = extractHostname(reference.url);
            return <li key={reference.number} value={reference.number} className="break-words tabular-nums">
              {researchReferenceUrl(reference.url) ?
                <a className="group/reference flex min-h-11 items-center justify-between gap-2 rounded-xl px-2 py-1.5 transition-colors hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
                  href={reference.url} target="_blank" rel="noopener noreferrer" aria-label={reference.title}
                  title={t("research.sources.newTab", { title: reference.title })}
                  aria-describedby={domain && reference.title !== reference.url ? domainId + reference.number : undefined}>
                  <span className="min-w-0 [overflow-wrap:anywhere]">
                    <span className="group-hover/reference:underline group-focus-visible/reference:underline">{reference.title}</span>
                    {domain && reference.title !== reference.url && <span id={domainId + reference.number} className="block text-xs text-muted-foreground">{domain}</span>}
                  </span>
                  <ArrowUpRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                </a> : reference.title}
            </li>;
          })}
        </ol>
      </section>}
      {limitations && <p className="rounded-lg border border-destructive/40 p-4 text-base" data-testid="research-report-limitations">{limitations}</p>}
    </article>;
}
