"use client";
import { LayoutGrid } from "lucide-react";
import { useMemo, useState } from "react";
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
  const next = [goal.trim(), instruction, goal.includes(standard) ? "" : standard].filter(Boolean).join("\n\n");
  return <details className="text-sm" data-testid="research-method">
    <summary className="cursor-pointer text-muted-foreground"><LayoutGrid aria-hidden className="size-4" />{t("research.review.method")}</summary>
    <div className="mt-3 flex flex-wrap gap-2">{methods.map(key =>
      <button key={key} type="button" aria-pressed={method === key} className="research-method-choice rounded-full border px-3 py-2 transition-colors"
        onClick={() => select(key)}>{t(`research.review.${key}` as const)}</button>)}</div>
    <p className="my-3 leading-6">{instruction} {standard}</p>
    <details className="my-3"><summary className="cursor-pointer text-muted-foreground">{t("research.review.sample")}</summary><blockquote className="mt-2 whitespace-pre-line border-l pl-4 leading-6">

      <p>{t(`research.review.${method}Example` as const)}</p>
    </blockquote></details>
    {goal.length <= limit && next.length > limit && <p role="alert">{t("research.review.limit")}</p>}
    <button type="button" className="rounded-md border px-3 py-2 disabled:bg-disabled disabled:text-disabled-foreground" disabled={disabled || !goal.trim() || next.length > limit || goal.includes(instruction)}
      onClick={(event) => { change(next); const panel = event.currentTarget.closest("details"); if (panel) { panel.open = false; panel.querySelector("summary")?.focus(); } }}>{t("research.review.apply")}</button>
  </details>;
}

export function ResearchReview({ state }: {state: GuidedResearchRuntime}) {
  const { t } = useI18n();
  const [term, search] = useState("");
  const [missing, filter] = useState(false);
  const [open, toggle] = useState(false);
  const rows = useMemo(() => reviewTasks({ tasks: state.tasks, sources: state.sources }), [state.tasks, state.sources]);
  if (!rows.length) return null;
  const needle = term.trim().toLowerCase();
  const covered = rows.filter(row => row.records.length).length;
  const visible = open ? rows.filter(({task, records}) => (!missing || !records.length) &&
    (!needle || [task.title, task.query, ...task.searchAttempts?.map(a => a.query) ?? [],
      ...records.flatMap(r => [r.title, r.verifiedExcerpt])].some(text => text?.toLowerCase().includes(needle)))) : [];
  return <details className="break-words rounded-xl border border-border bg-card p-4 text-sm" data-testid="research-evidence-review"
    onToggle={event => toggle(event.currentTarget.open)}>
    <summary className="cursor-pointer font-semibold">{t("research.review.audit")} · {t("research.review.count")} {covered}/{rows.length}</summary>
    {open && <><progress className="mt-3 h-1 w-full overflow-hidden rounded-full [&::-webkit-progress-bar]:bg-muted [&::-webkit-progress-value]:bg-primary" max={rows.length} value={covered} aria-label={t("research.review.count")} />
      <p className="my-2 text-muted-foreground">{t("research.review.partial")}</p>
      <div className="flex flex-wrap items-center gap-3"><input type="search" aria-label={t("research.review.find")} placeholder={t("research.review.find")}
        className="min-w-0 flex-1 rounded-md border bg-background p-2" value={term} onChange={event => search(event.target.value)}/>
        <label><input type="checkbox" checked={missing} onChange={event => filter(event.target.checked)}/> {t("research.review.missing")}</label></div>
      {!visible.length && <p role="status">{t("research.review.none")}</p>}
      {visible.map(({task, records}) => <details key={task.id} className="mt-3 break-words border-t pt-3">
        <summary className="cursor-pointer">{task.title || task.query} · {records.length || t("research.review.gap")}</summary>
        {task.searchAttempts?.map((attempt, index) => <p key={index} className="my-2 text-muted-foreground">{t(`research.review.${attempt.status}` as const)} · {attempt.query}</p>)}
        {records.map(record => <blockquote className="my-3 border-l-2 pl-3 leading-6" key={record.id}>{record.verifiedExcerpt}
          <a className="block underline" target="_blank" rel="noopener noreferrer" href={record.url}>{record.title} ↗</a></blockquote>)}
      </details>)}</>}
  </details>;
}

export function ResearchDelivery({ report }: {report: ReportDocument}) {
  const { t, locale } = useI18n();
  const [copied, setCopied] = useState(false);
  function save(brief: boolean) {
    const markdown = researchReportMarkdown(brief ? {...report, sections: [], introduction: undefined} : report);
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([markdown], {type: "text/markdown;charset=utf-8"}));
    link.download = (report.title + "-" + t(brief ? "research.review.brief" : "research.review.full")).replace(/[\\/:*?"<>|]/g, "-") + ".md";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  }
  async function copyFullMarkdown() {
    const markdown = researchReportMarkdown(report);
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
