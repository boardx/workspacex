import { extractHostname } from "@/lib/research-source-insights";
import { ChevronDown, Sparkles } from "lucide-react";
import { useI18n } from "@/lib/i18n/provider";
import type { GuidedResearchRuntime } from "@/lib/guided-research-api";
import { reviewTasks } from "@/lib/research-review";

export function ResearchLiveNotes({state}: {state: GuidedResearchRuntime}) {
  const {t} = useI18n();
  const rows = reviewTasks(state);
  const sections = state.outline.filter(section => section.enabled);
  const updates = state.activity?.filter(event => event.executionVersion === state.version && event.summary.trim()) ?? [];
  const events = updates.filter((item, i) => item.summary.trim() !== updates[i - 1]?.summary.trim());
  const active = rows.filter(row => sections.some(section => section.id === row.task.sectionId));
  const running = active.filter(row => row.task.status === "running").length;
  const covered = active.filter(row => row.records.length > 0).length;
  const pending = state.busy && !state.errorCode && state.controlStatus !== "paused" && Date.parse(state.leaseUntil ?? "") > Date.now() && !state.sources.length;
  return <article className="min-w-0 py-5" data-testid="research-live-notes">
    <h2 className="sr-only">{t("research.notes.heading")}</h2>
    {pending && !updates.length ? <div role="status">
      <p className="mb-4 text-sm text-muted-foreground">{t("research.notes.pending")}</p>
      {Array.from({length: Math.min(4, sections.length || 1)}, (_, row) => <div key={row} className="mb-7 ml-2 space-y-2 border-l pl-6" aria-hidden>
        {["w-1/2","w-full","w-full","w-3/5"].map((width,i) => <div key={i} className={`h-3 rounded-full bg-muted motion-safe:animate-pulse ${width}`} />)}
      </div>)}
    </div> : <>
    {active.length > 0 && <div className="flex flex-wrap gap-3 text-sm tabular-nums text-muted-foreground">
      <span>{t("research.notes.covered")} · {covered}/{active.length}</span>
      {running > 0 && <span>{t("research.notes.runningCount")} · {running}</span>}
    </div>}
    {!events.length && !covered && !running && !active.some(row => row.task.status === "failed") &&
      <p role="status" className="py-4 text-sm text-muted-foreground">{t("research.notes.empty")}</p>}
    {events.length > 3 && <details className="mt-3 text-sm text-muted-foreground">
      <summary className="cursor-pointer py-2">{t("research.notes.older")} · {events.length - 3}</summary>
      <ol className="max-h-48 space-y-2 overflow-auto overscroll-contain break-words">{events.slice(0,-3).map((event,i) => <li key={i}>{event.summary}</li>)}</ol>
    </details>}
    {events.length > 0 && <ol aria-label={t("research.notes.events")} className="ml-2 mt-6 space-y-5 break-words leading-7">{events.slice(-3).map((event,i) => <li className="border-l pl-6" key={i}>{event.summary}</li>)}</ol>}
    {sections.map(section => {
      const tasks = rows.filter(r => r.task.sectionId === section.id);
      const records = Array.from(new Map(tasks.flatMap(r => r.records).map(source => [source.id, source])).values());
      const searches = [...new Set(tasks.flatMap(({task}) => task.searchAttempts?.map(attempt => attempt.query.trim()).filter(Boolean) ?? []))];
      const missing = tasks.filter(row => !row.records.length && row.task.status === "running").slice(0, 1);
      const failed = tasks.filter(row => row.task.status === "failed" && !row.records.length);
      if (!records.length && !missing.length && !failed.length) return null;
      return <section key={section.id} className="ml-2 mt-8 space-y-3 border-l pl-6">
        <h3 className="relative break-words font-semibold"><Sparkles aria-hidden className="absolute -left-[34px] top-0 size-5 bg-card" />{section.title}</h3>

        {records.filter((source, i) => source.presentation?.summary?.trim() && records.findIndex(other => other.presentation?.summary?.trim() === source.presentation?.summary?.trim()) === i).slice(0, 2).map(source => source.presentation && <p key={source.id} className="break-words leading-7">
          {source.presentation.summary}
        </p>)}
        {records.length > 0 && <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,210px),1fr))] gap-2">
          {records.map(source => {
            const host = extractHostname(source.url);
            const title = source.presentation?.title || source.title;
            return <a key={source.id} href={source.url} title={title} target="_blank" rel="noreferrer"
              className="research-chip flex min-w-0 items-center gap-2 rounded-full px-3 py-2 text-sm transition-colors hover:bg-accent">
              <span aria-hidden className="grid size-5 shrink-0 place-items-center rounded-full bg-card uppercase">{host?.[0]}</span>
              <span className="max-w-[40%] shrink-0 truncate text-muted-foreground">{host}</span>
              <span className="truncate">{title}</span>
            </a>;
          })}
        </div>}
        {(records.length > 0 || searches.length > 0) && <details className="group space-y-3">
          <summary className="flex w-fit max-w-full cursor-pointer list-none items-center gap-2 rounded-full research-chip px-3 py-2 text-xs font-medium transition-colors hover:bg-accent">
            <span aria-hidden className="flex -space-x-1">
              {Array.from(new Set(records.map(source => {
                try { return new URL(source.url).hostname.replace(/^www[.]/, ""); }
                catch { return source.title; }
              }))).slice(0,3).map(host => <span key={host} title={host} className="grid size-5 place-items-center rounded-full bg-card uppercase text-primary ring-1 ring-border">{host[0]}</span>)}
            </span>
            {records.length ? t("research.notes.sources") : t("research.notes.queries")} · {records.length || searches.length}
            <ChevronDown aria-hidden className="size-4 shrink-0 group-open:rotate-180" />
          </summary>
          <div className="max-h-[48dvh] space-y-4 overflow-auto overscroll-contain">
          {records.map(source => <figure key={source.id} className="space-y-1 border-l-2 border-primary/40 pl-4 text-sm">
            <figcaption><a href={source.url} target="_blank" rel="noreferrer" className="break-words font-medium text-primary transition-colors hover:underline">{source.presentation?.title || source.title}</a><span className="ml-2 break-all text-xs text-muted-foreground">{extractHostname(source.url)}</span></figcaption>
            {source.verifiedExcerpt && <blockquote className="break-words leading-6 text-muted-foreground">{source.verifiedExcerpt}</blockquote>}
          </figure>)}
          </div>
        {searches.length > 0 && (records.length > 0 ? <details className="text-sm text-muted-foreground">
          <summary className="cursor-pointer">{t("research.notes.queries")} · {searches.length}</summary>
          <ul className="mt-2 list-disc space-y-1 break-words pl-5">{searches.map(query => <li key={query}>{query}</li>)}</ul>
        </details> : <ul className="space-y-1 break-words text-sm">{searches.map(query => <li key={query}>{query}</li>)}</ul>)}
        </details>}
        {failed.map(({task}) => <p key={task.id} className="break-words text-sm text-muted-foreground">{t("research.notes.failedQuery")} · {task.query}</p>)}
        {missing.map(({task}) => <p key={task.id} className="break-words rounded-md bg-muted/50 px-3 py-2 text-sm">
          <strong>{t(task.status === "running" ? "research.notes.search" : "research.notes.gap")}</strong> · {task.searchAttempts?.at(-1)?.query || task.query}
        </p>)}
      </section>;
    })}
    </>}
  </article>;
}
