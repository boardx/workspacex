import { ChevronDown, Sparkles } from "lucide-react";
import { useI18n } from "@/lib/i18n/provider";
import type { GuidedResearchRuntime } from "@/lib/guided-research-api";
import { reviewTasks } from "@/lib/research-review";

export function ResearchLiveNotes({state}: {state: GuidedResearchRuntime}) {
  const {t} = useI18n();
  const rows = reviewTasks(state);
  const sections = state.outline.filter(section => section.enabled);
  const updates = state.activity?.filter(event => event.executionVersion === state.version && event.summary.trim()) ?? [];
  const pending = state.busy && !state.errorCode && state.controlStatus !== "paused" && Date.parse(state.leaseUntil ?? "") > Date.now() && !state.sources.length;
  return <article className="min-w-0 py-5" data-testid="research-live-notes">
    <h2 className="sr-only">{t("research.notes.heading")}</h2>
    {pending && !updates.length ? <div role="status">
      <span className="sr-only">{t("research.notes.pending")}</span>
      {[0,1,2,3].map(row => <div key={row} className="mb-7 ml-2 space-y-2 border-l pl-6" aria-hidden>
        {["w-1/2","w-full","w-full","w-3/5"].map((width,i) => <div key={i} className={`h-3 rounded-full bg-muted motion-safe:animate-pulse ${width}`} />)}
      </div>)}
    </div> : <>
    {updates.length > 0 && <ol aria-label={t("research.notes.events")} className="ml-2 mt-6 space-y-5 break-words leading-7">{updates.map((event,i) => <li className="border-l pl-6" key={i}>{event.summary}</li>)}</ol>}
    {sections.map(section => {
      const tasks = rows.filter(r => r.task.sectionId === section.id);
      const records = Array.from(new Map(tasks.flatMap(r => r.records).map(source => [source.id, source])).values());
      const searches = [...new Set(tasks.flatMap(({task}) => task.searchAttempts?.map(attempt => attempt.query.trim()).filter(Boolean) ?? []))];
      const missing = tasks.filter(row => !row.records.length && row.task.status === "running").slice(0, 1);
      if (!records.length && !missing.length) return null;
      return <section key={section.id} className="ml-2 mt-8 space-y-3 border-l pl-6">
        <h3 className="relative break-words font-semibold"><Sparkles aria-hidden className="absolute -left-[34px] top-0 size-5 bg-card" />{section.title}</h3>

        {records.filter((source, i) => source.presentation?.summary?.trim() && records.findIndex(other => other.presentation?.summary?.trim() === source.presentation?.summary?.trim()) === i).slice(0, 2).map(source => source.presentation && <p key={source.id} className="break-words leading-7">
          {source.presentation.summary}
        </p>)}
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
          {records.map(source => <figure key={source.id} className="space-y-1 border-l-2 border-primary/40 pl-4 text-sm">
            <figcaption><a href={source.url} target="_blank" rel="noreferrer" className="break-words font-medium text-primary transition-colors hover:underline">{source.presentation?.title || source.title}</a></figcaption>
            {source.verifiedExcerpt && <blockquote className="break-words leading-6 text-muted-foreground">{source.verifiedExcerpt}</blockquote>}
          </figure>)}
        {searches.length > 0 && (records.length > 0 ? <details className="text-sm text-muted-foreground">
          <summary className="cursor-pointer">{t("research.notes.queries")} · {searches.length}</summary>
          <ul className="mt-2 list-disc space-y-1 break-words pl-5">{searches.map(query => <li key={query}>{query}</li>)}</ul>
        </details> : <ul className="space-y-1 break-words text-sm">{searches.map(query => <li key={query}>{query}</li>)}</ul>)}
        </details>}
        {missing.map(({task}) => <p key={task.id} className="break-words rounded-md bg-muted/50 px-3 py-2 text-sm">
          <strong>{t(task.status === "running" ? "research.notes.search" : "research.notes.gap")}</strong> · {task.searchAttempts?.at(-1)?.query || task.query}
        </p>)}
      </section>;
    })}
    </>}
  </article>;
}
