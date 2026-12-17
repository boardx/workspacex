import { BookOpen, ChevronDown, Globe, Sparkles } from "lucide-react";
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
    <div className="flex items-center gap-4">
      <Sparkles aria-hidden className="size-5 shrink-0" />
      <h3 className="font-semibold">{t("research.notes.scopeTitle")}</h3>
    </div>
    <p className="ml-2 mt-3 break-words border-l pl-6 leading-7">{sections.map(section => section.title).join(" · ") || state.brief.topic}</p>
    {updates.length > 0 && <ol aria-label={t("research.notes.events")} className="ml-2 mt-6 space-y-5 break-words leading-7">{updates.map((event,i) => <li className="border-l pl-6" key={i}>{event.summary}</li>)}</ol>}
    {sections.map(section => {
      const tasks = rows.filter(r => r.task.sectionId === section.id);
      const records = Array.from(new Map(tasks.flatMap(r => r.records).map(source => [source.id, source])).values());
      const searches = [...new Set(tasks.flatMap(({task}) => task.searchAttempts?.map(attempt => attempt.query.trim()).filter(Boolean) ?? []))];
      const missing = tasks.filter(row => !row.records.length);
      return <section key={section.id} className="ml-2 mt-8 space-y-3 border-l pl-6">
        <h3 className="break-words font-semibold">{section.title}</h3>
        <ul className="space-y-1 break-words leading-7">{section.questions.map((question,i) => <li key={i}>{question}</li>)}</ul>
        {searches.length > 0 && <details className="text-sm text-muted-foreground">
          <summary className="cursor-pointer">{t("research.notes.queries")} · {searches.length}</summary>
          <ul className="mt-2 list-disc space-y-1 break-words pl-5">{searches.map(query => <li key={query}>{query}</li>)}</ul>
        </details>}
        {records.filter((source, i) => source.presentation?.summary?.trim() && records.findIndex(other => other.presentation?.summary?.trim() === source.presentation?.summary?.trim()) === i).slice(0, 2).map(source => source.presentation && <p key={source.id} className="break-words leading-7">
          <span className="mr-2 font-medium">{source.presentation.title}</span>{source.presentation.summary}
        </p>)}
        {records.length > 0 && <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {records.map(source => {
            const title = source.presentation?.title || source.title;
            let host = "";
            try { host = new URL(source.url).hostname.replace(/^www[.]/, ""); } catch { /* Relative material link. */ }
            return <a key={source.id} href={source.url} title={title} target="_blank" rel="noreferrer" className="flex min-w-0 items-center gap-2 rounded-full research-chip px-3 py-2 text-xs transition-colors hover:bg-accent">
              <Globe aria-hidden className="size-4 shrink-0 text-muted-foreground" />{host && <span className="max-w-[38%] shrink-0 truncate">{host}</span>}<span className="truncate">{title}</span>
            </a>;
          })}
        </div>}
        {records.length > 0 && <details className="group space-y-3">
          <summary className="flex w-fit max-w-full cursor-pointer list-none items-center gap-2 rounded-full research-chip px-4 py-2 text-xs font-medium transition-colors hover:bg-accent">
            <BookOpen aria-hidden className="size-4 shrink-0" />{t("research.notes.sources")} · {records.length}
            <ChevronDown aria-hidden className="size-4 shrink-0 group-open:rotate-180" />
          </summary>
          {records.map(source => <figure key={source.id} className="border-l-2 border-primary/40 pl-4 text-sm">
          <blockquote className="break-words leading-6">{source.verifiedExcerpt}</blockquote>
          <figcaption className="mt-1 truncate text-xs text-muted-foreground">{source.presentation?.title ?? source.title}</figcaption>
        </figure>)}
        </details>}
        {missing.map(({task}) => <p key={task.id} className="break-words rounded-md bg-muted/50 px-3 py-2 text-sm">
          <strong>{t(task.status === "running" ? "research.notes.search" : "research.notes.gap")}</strong> · {task.searchAttempts?.at(-1)?.query || task.query}
        </p>)}
      </section>;
    })}
    </>}
  </article>;
}
