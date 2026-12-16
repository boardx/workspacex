import { BookOpen, ChevronDown, Telescope, Globe, Sparkles } from "lucide-react";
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
    <header className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="flex items-center gap-3 text-xl font-medium"><Telescope aria-hidden className="size-6" />{t("research.notes.heading")}</h2>
      <span className="rounded-full bg-[#eff4f9] text-slate-800 px-3 py-1 text-xs">{t("research.review.count")} {rows.filter(r => r.records.length).length}/{rows.length}</span>
    </header>
    <p className="mt-2 text-sm text-muted-foreground">{t("research.notes.scope")}</p>
    <div className="mt-8 flex items-start gap-3">
      <Sparkles aria-hidden className="mt-1 size-4 shrink-0" />
      <div className="min-w-0 break-words">
        <h3 className="font-semibold">{t("research.notes.scopeTitle")}</h3>
        <p className="mt-2 leading-7">{sections.map(section => section.title).join(" · ") || state.brief.topic}</p>
      </div>
    </div>
    {updates.length > 0 && <details open className="ml-2 mt-5 border-l pl-6">
      <summary className="cursor-pointer font-medium">{t("research.notes.events")}</summary>
      <ol className="mt-3 space-y-3 break-words text-sm leading-6">{updates.map((event,i) => <li key={i}>{event.summary}</li>)}</ol>
    </details>}
    {pending && <div className="ml-2 mt-6 space-y-3 border-l pl-6 text-sm text-muted-foreground">
      {t("research.notes.pending")}
      {["w-1/2","w-full","w-4/5"].map(width => <div key={width} aria-hidden className={`h-3 rounded-full bg-[#eff4f9] text-slate-800 motion-safe:animate-pulse ${width}`} />)}
    </div>}
    {sections.map((section,index) => {
      const tasks = rows.filter(r => r.task.sectionId === section.id);
      const records = Array.from(new Map(tasks.flatMap(r => r.records).map(source => [source.id, source])).values());
      const searches = [...new Set(tasks.flatMap(({task}) => task.searchAttempts?.map(attempt => attempt.query.trim()).filter(Boolean) ?? []))];
      const missing = tasks.filter(row => !row.records.length);
      return <section key={section.id} className="ml-2 mt-8 space-y-3 border-l pl-6">
        <h3 className="flex gap-3 break-words text-lg font-medium"><span className="text-muted-foreground">{String(index+1).padStart(2,"0")}</span>{section.title}</h3>
        <ul className="space-y-1 break-words text-sm leading-6 text-muted-foreground">{section.questions.map((question,i) => <li key={i}>{question}</li>)}</ul>
        {searches.length > 0 && <details className="text-sm text-muted-foreground">
          <summary className="cursor-pointer">{t("research.notes.queries")} · {searches.length}</summary>
          <ul className="mt-2 list-disc space-y-1 break-words pl-5">{searches.map(query => <li key={query}>{query}</li>)}</ul>
        </details>}
        {records.slice(0, 2).map(source => source.presentation?.summary?.trim() && <p key={source.id} className="break-words text-sm leading-7">
          <span className="mr-2 font-medium">{source.presentation.title}</span>{source.presentation.summary}
        </p>)}
        {records.length > 0 && <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {records.map(source => {
            const title = source.presentation?.title || source.title;
            return <a key={source.id} href={source.url} title={title} target="_blank" rel="noreferrer" className="flex min-w-0 items-center gap-2 rounded-full bg-[#eff4f9] text-slate-800 px-3 py-2 text-xs transition-colors hover:bg-accent">
              <Globe aria-hidden className="size-4 shrink-0 text-muted-foreground" /><span className="truncate">{title}</span>
            </a>;
          })}
        </div>}
        {records.length > 0 && <details className="group space-y-3">
          <summary className="flex w-fit max-w-full cursor-pointer list-none items-center gap-2 rounded-full bg-[#eff4f9] text-slate-800 px-4 py-2 text-xs font-medium transition-colors hover:bg-accent">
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
  </article>;
}
