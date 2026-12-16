"use client";
import { useI18n } from "@/lib/i18n/provider";
import type { MessageKey } from "@/lib/i18n/messages";
import { useEffect, useState } from "react";
import { researchExecutionTimeline, type ExecutionStatus } from '@/lib/research-execution-timeline';
import type { GuidedResearchRuntime } from '@/lib/guided-research-api';
const labels: Record<ExecutionStatus, MessageKey> = { pending: "research.executionStatus.pending", running: "research.executionStatus.running", completed: "ui.completed", failed: "ui.failed", warning: "research.executionStatus.warning", paused: "ui.paused", interrupted: "research.executionStatus.interrupted" };
export function GuidedResearchExecutionTimeline({state,interrupted=false,compact=false}:{state:GuidedResearchRuntime;interrupted?:boolean;compact?:boolean}) {
  const { t, locale } = useI18n();
  const timeline=researchExecutionTimeline(state,interrupted,locale);
  const [now, setNow] = useState<number | null>(null);
  const leaseEnd = Date.parse(state.leaseUntil ?? "");
  const timing = state.busy && !interrupted && state.controlStatus !== "paused";
  useEffect(() => {
    const current = Date.now();
    setNow(current);
    if (!timing || !(current < leaseEnd)) return;
    const timer = setInterval(() => {
      const tick = Date.now();
      setNow(tick);
      if (tick >= leaseEnd) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [state.sessionId, state.version, timing, leaseEnd]);
  const started = state.activity?.find(event => event.executionVersion === state.version && event.status === 'started');
  const startedAt = started ? Date.parse(started.occurredAt) : NaN;
  const elapsed = now !== null && timing && now < leaseEnd && Number.isFinite(startedAt) ? Math.max(0, Math.floor((now - startedAt) / 1000)) : null;
  const findings = state.completed || state.report ? [] : state.sources
    .filter(source => source.decision === "accepted" && source.verifiedExcerpt)
    .slice(0, 3);
  return <section aria-label={t("research.timeline.heading")} data-testid="research-execution-timeline" className={compact ? "rounded-3xl bg-muted/60 p-5" : "rounded-xl border border-border bg-card p-5"}>
    <h2 className="text-base font-semibold">{t("research.timeline.heading")}</h2>
    {elapsed !== null && <p className="mt-2 text-sm text-muted-foreground" data-testid="research-execution-elapsed">{t("research.timeline.elapsed", { minutes: Math.floor(elapsed / 60), seconds: elapsed % 60 })}</p>}
    <p role="status" className="mt-2 text-sm text-muted-foreground">{timeline.summary}</p>
    <ol className="mt-4 space-y-3">{timeline.rows.map(row=><li key={row.id} data-testid={`execution-${row.id}`} className="relative pl-5 text-sm before:absolute before:-bottom-4 before:left-1 before:top-4 before:w-px before:bg-border last:before:hidden"><span aria-hidden className={`absolute left-0 top-1.5 size-2 rounded-full ${row.status === "running" ? "bg-primary motion-safe:animate-pulse" : row.status === "completed" ? "bg-success" : row.status === "failed" || row.status === "interrupted" ? "bg-destructive" : "border border-muted-foreground/50"}`} /><div className="flex items-start justify-between gap-4"><span>{row.title}</span><span className={row.status==='failed'?'shrink-0 text-destructive':'shrink-0 text-muted-foreground'}>{row.id === 'documents' && row.status === 'warning' ? t('research.timeline.continueDocuments') : t(labels[row.status])}</span></div>{row.detail && <p className="mt-1 break-words text-xs text-muted-foreground">{row.detail}</p>}</li>)}</ol>
    {compact && state.activity?.some(event => event.executionVersion === state.version) && <div className="mt-4 space-y-2 border-t pt-4 text-sm">
      {state.activity?.filter(event => event.executionVersion === state.version).slice(-3).reverse().map((event,i) =>
        <p key={i} className="break-words border-l-2 border-primary/40 pl-3">{event.summary}</p>)}
    </div>}
    {!compact && findings.length > 0 && <div className="mt-5 border-t border-border pt-4" data-testid="research-verified-excerpts">
      <h3 className="text-sm font-semibold">{t("research.timeline.verifiedExcerpts")}</h3>
      <ul className="mt-3 space-y-3">{findings.map(source => <li key={source.id} className="text-sm">
        <blockquote className="line-clamp-3 break-words">{source.verifiedExcerpt}</blockquote>
        <a className="break-words text-muted-foreground underline" href={source.url} target="_blank" rel="noreferrer">{source.presentation?.title ?? source.title}</a>
      </li>)}</ul>
    </div>}
  </section>;
}
