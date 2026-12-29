"use client";
import { ChevronDown, LayoutGrid } from "lucide-react";
import { browsableSources } from "./guided-research-source-workspace";
import { extractHostname } from "@/lib/research-source-insights";
import { useId, useMemo, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n/provider";
import type { GuidedResearchRuntime } from "@/lib/guided-research-api";
import { researchReportMarkdown, type ReportDocument } from "@/lib/research-report-document";
import { reviewTasks } from "@/lib/research-review";

const methods = ["industry", "ai", "design"] as const;
export function ResearchMethod({ goal, limit, disabled, change }: {
  goal: string; limit: number; disabled: boolean; change: (goal: string) => void;
}) {
  const { t } = useI18n();
  const [method, select] = useState<typeof methods[number]>("industry");
  const instruction = t(`research.review.${method}Plan` as const);
  const standard = t("research.review.standard");
  const hint = useId();
  const applied = goal.includes(instruction);
  const next = [goal, instruction, goal.includes(standard) ? "" : standard].filter(Boolean).join("\n\n");
  const status = applied ? t("research.review.applied") : !goal.trim() ? t("research.review.needGoal")
    : next.length > limit ? t("research.review.limit") : "";
  return <details onKeyDown={event => {
    if (event.key !== "Escape" || !event.currentTarget.open) return;
    const panel = event.currentTarget.querySelector("details[open]") ?? event.currentTarget;
    panel.removeAttribute("open");
    panel.querySelector("summary")?.focus();
    event.stopPropagation();
  }} className="research-method group/method text-sm" data-testid="research-method">
    <summary className="flex min-h-11 w-fit cursor-pointer list-none items-center gap-2 rounded-full bg-muted px-3 text-muted-foreground transition-colors hover:text-foreground">
      <LayoutGrid aria-hidden className="size-4" />{t("research.review.method")}<ChevronDown aria-hidden className="size-4 motion-safe:transition-transform group-open/method:rotate-180" />
    </summary>
    <p className="mt-3 text-sm text-muted-foreground">{t("research.intake.framework")}</p>
    <div role="group" aria-label={t("research.review.method")} className="mt-3 flex flex-wrap gap-2">{methods.map(key =>
      <button key={key} type="button" aria-pressed={method === key} className="research-method-choice min-h-11 rounded-full border px-3 py-2 transition-colors hover:bg-muted focus-visible:outline-ring"
        onClick={() => select(key)}>{t(`research.review.${key}` as const)}</button>)}</div>
    <div className="my-3 space-y-2 leading-6">
      <p className="font-medium">{t(`research.intake.${method}Question` as const)}</p>
      <p>{instruction}</p>
      {!goal.includes(standard) && <p className="text-muted-foreground">{standard}</p>}
    </div>
    <details key={method} className="group/sample mb-3"><summary className="flex min-h-10 w-fit cursor-pointer list-none items-center gap-2 text-muted-foreground transition-colors hover:text-foreground">
      {t("research.review.sample")}<ChevronDown aria-hidden className="size-4 motion-safe:transition-transform group-open/sample:rotate-180" />
    </summary><blockquote className="max-h-56 overflow-auto whitespace-pre-line rounded-xl bg-muted p-4 leading-6" tabIndex={0}>

      <p>{t(`research.review.${method}Example` as const)}</p>
    </blockquote></details>
    {status && <p role="status" id={hint} className="mb-2 text-muted-foreground">{status}</p>}
    <button type="button" className="min-h-11 rounded-full border px-4 py-2 font-medium transition-colors hover:bg-muted disabled:bg-disabled disabled:text-disabled-foreground" aria-describedby={status ? hint : undefined} disabled={disabled || Boolean(status)}
      onClick={(event) => { change(next); const panel = event.currentTarget.closest("details"); if (panel) { panel.open = false; panel.querySelector("summary")?.focus(); } }}>{t("research.review.apply")}</button>
  </details>;
}

export function ResearchReview({ state }: {state: GuidedResearchRuntime}) {
  const { t } = useI18n();
  const [term, search] = useState("");
  const [missing, filter] = useState(false);
  const [open, toggle] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const rows = useMemo(() => {
    const disabled = new Set(state.outline.filter(section => !section.enabled).map(section => section.id));
    return reviewTasks({ tasks: state.tasks.filter(task => !disabled.has(task.sectionId)), sources: state.sources });
  }, [state.outline, state.tasks, state.sources]);
  if (!rows.length) return null;
  const terms = term.normalize("NFKC").trim().toLowerCase().split(/\s+/).filter(Boolean);
  function reset() {
    search("");
    filter(false);
    field.current?.focus();
  }
  const links = new Set(browsableSources(state.sources));
  const covered = rows.filter(row => row.records.length).length;
  const running = state.busy && !state.errorCode && state.controlStatus !== "paused" && Date.parse(state.leaseUntil ?? "") > Date.now()
    ? rows.filter(row => row.task.status === "running").length : 0;
  const visible = open ? rows.filter(({task, records}) => {
    if (missing && records.length) return false;
    if (!terms.length) return true;
    const text = [task.title, task.query, ...task.searchAttempts?.map(a => a.query) ?? [],
      ...records.flatMap(r => [r.title, r.presentation?.title, r.url, extractHostname(r.url), r.verifiedExcerpt])]
      .join(" ").normalize("NFKC").toLowerCase();
    return terms.every(word => text.includes(word));
  }) : [];
  return <details className="group/review break-words border-b border-border text-sm open:pb-4" data-testid="research-evidence-review"
    onKeyDown={event => {
      if (event.key !== "Escape" || event.nativeEvent.isComposing || event.keyCode === 229 || event.repeat) return;
      const panel = (event.target as HTMLElement).closest("details[open]");
      if (!panel) return;
      event.preventDefault();
      event.stopPropagation();
      panel.removeAttribute("open");
      panel.querySelector("summary")?.focus();
    }}
    onToggle={event => toggle(event.currentTarget.open)}>
    <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg py-2 font-medium transition-colors hover:bg-muted/70 focus-visible:outline-ring">
      <span className="flex flex-1 flex-wrap items-center justify-between gap-x-3 gap-y-1">
        {t("research.review.audit")}
        <span className="flex flex-wrap gap-x-3 font-normal tabular-nums text-muted-foreground">
          <span className="whitespace-nowrap">{t("research.review.count")} {covered}/{rows.length}</span>
          {running > 0 && <span className="whitespace-nowrap">{t("research.notes.runningCount")} {running}</span>}
        </span>
      </span>
      <ChevronDown aria-hidden className="size-4 shrink-0 text-muted-foreground motion-safe:transition-transform group-open/review:rotate-180" />
    </summary>
    {open && <><progress className="mt-3 h-1 w-full overflow-hidden rounded-full [&::-webkit-progress-bar]:bg-muted [&::-webkit-progress-value]:bg-primary" max={rows.length} value={covered} aria-label={t("research.review.count")} />
      <p className="my-2 text-muted-foreground">{t("research.review.partial")}</p>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1"><input ref={field} type="search" onKeyDown={event => {
          if (event.key === "Escape" && !event.nativeEvent.isComposing && event.keyCode !== 229 && (term || missing)) {
            event.preventDefault(); event.stopPropagation();
            reset();
          }
        }} aria-label={t("research.review.find")} placeholder={t("research.review.find")}
        className="min-h-11 min-w-0 basis-full rounded-xl border bg-background px-3 focus-visible:outline-ring sm:flex-1" value={term} onChange={event => search(event.target.value)}/>
        <label className="inline-flex min-h-11 cursor-pointer items-center gap-2"><input className="size-4" type="checkbox" checked={missing} onChange={event => filter(event.target.checked)}/> {t("research.review.missing")}</label>
        {(missing || term) && <button type="button" className="min-h-11 rounded-lg px-2 underline underline-offset-4 transition-colors hover:bg-muted" onClick={reset}>{t("research.sources.reset")}</button>}
      </div>
      {Boolean(visible.length && (terms.length || missing)) && <p role="status" className="mt-2 text-muted-foreground">{t("research.sources.matches")} {visible.length} / {rows.length}</p>}
      {!visible.length && <p role="status" className="my-3 rounded-xl bg-muted p-4 text-center text-muted-foreground">{t("research.review.none")}</p>}
      {visible.map(({task, records}) => <details key={task.id} className="group/task mt-1 break-words border-t">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg py-2 transition-colors hover:bg-muted focus-visible:outline-ring">
          <span className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-1">
            <span className="min-w-0 font-medium">{task.title || task.query}</span>
            <span className="text-sm tabular-nums text-muted-foreground">{records.length ? t("research.review.excerpts", { count: records.length }) : t(task.status === "failed" ? "research.notes.failedQuery" : "research.review.gap")}</span>
          </span><ChevronDown aria-hidden className="size-4 shrink-0 motion-safe:transition-transform group-open/task:rotate-180" />
        </summary>
        {!task.searchAttempts?.length && <p className="my-2 text-muted-foreground">{t("research.review.original")} · {task.query}</p>}
        {!task.searchAttempts?.length && !records.length && <p className="text-muted-foreground">{t("research.review.noAttempts")}</p>}
        {task.searchAttempts?.map((attempt, index) => <p key={index} className="my-2 text-muted-foreground">{t(`research.review.${attempt.status}` as const)} · {attempt.query}</p>)}
        {records.map(record => <blockquote className="my-3 border-l-2 pl-3 leading-6" key={record.id}>{record.verifiedExcerpt}
          {links.has(record) ? <a className="mt-1 block break-words text-muted-foreground underline underline-offset-4" target="_blank" rel="noopener noreferrer" href={record.url}>{record.presentation?.title || record.title} · {extractHostname(record.url)} ↗</a>
            : <span className="block text-muted-foreground">{record.title}</span>}</blockquote>)}
      </details>)}</>}
  </details>;
}

export function ResearchDelivery({ report, stamp }: {report: ReportDocument; stamp?: string}) {
  const { t, locale } = useI18n();
  const [copied, setCopied] = useState(false);
  function exportMarkdown(brief: boolean) {
    return researchReportMarkdown(brief ? {...report, stamp, sections: [], introduction: undefined} : {...report, stamp});
  }
  function save(brief: boolean) {
    const markdown = exportMarkdown(brief);
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([markdown], {type: "text/markdown;charset=utf-8"}));
    link.download = (report.title + "-" + t(brief ? "research.review.brief" : "research.review.full")).replace(/[\\/:*?"<>|]/g, "-") + ".md";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  }
  async function copyFullMarkdown() {
    const markdown = exportMarkdown(false);
    try {
      await navigator.clipboard?.writeText(markdown);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }
  return <div className="flex flex-wrap justify-end gap-3 text-sm" data-testid="research-markdown-downloads">
    <button type="button" data-testid="research-copy-markdown" className="rounded-md border px-3 py-2" onClick={() => void copyFullMarkdown()}>
      {copied ? (locale === "en" ? "Copied Markdown" : "已复制 Markdown") : (locale === "en" ? "Copy Markdown" : "复制 Markdown")}
    </button>
    {[true,false].map(brief => <button key={String(brief)} type="button" className="rounded-md border px-3 py-2" onClick={() => save(brief)}>
      {t(brief ? "research.review.brief" : "research.review.full")} ↓ Markdown</button>)}
  </div>;
}
