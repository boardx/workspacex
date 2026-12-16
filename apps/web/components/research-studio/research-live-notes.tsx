import { useI18n } from "@/lib/i18n/provider";
import type { GuidedResearchRuntime } from "@/lib/guided-research-api";
import { reviewTasks } from "@/lib/research-review";

export function ResearchLiveNotes({state}: {state: GuidedResearchRuntime}) {
  const {t} = useI18n();
  const rows = reviewTasks(state);
  const sections = state.outline.filter(section => section.enabled);
  return <article className="min-w-0 rounded-xl border bg-card p-5 sm:p-8" data-testid="research-live-notes">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-xl font-semibold">{t("research.notes.heading")}</h2>
      <span className="rounded-full bg-muted px-3 py-1 text-xs">{t("research.review.count")} {rows.filter(r => r.records.length).length}/{rows.length}</span>
    </header>
    <p className="mt-2 text-sm text-muted-foreground">{t("research.notes.scope")}</p>
    {sections.map((section,index) => {
      const tasks = rows.filter(r => r.task.sectionId === section.id);
      const records = Array.from(new Map(tasks.flatMap(r => r.records).map(source => [source.id, source])).values());
      const missing = tasks.filter(row => !row.records.length);
      return <section key={section.id} className="mt-6 space-y-3 border-t pt-5">
        <h3 className="flex gap-3 break-words text-base font-semibold"><span className="text-muted-foreground">{String(index+1).padStart(2,"0")}</span>{section.title}</h3>
        <p className="break-words text-sm leading-6 text-muted-foreground">{section.questions.join(" · ")}</p>
        {records.slice(0,2).map(source => <figure key={source.id} className="border-l-2 border-primary/40 pl-4 text-sm">
          <blockquote className="line-clamp-3 break-words leading-6">{source.verifiedExcerpt}</blockquote>
          <figcaption className="mt-1 truncate text-xs text-muted-foreground"><a href={source.url} target="_blank" rel="noreferrer" className="underline underline-offset-4">{source.presentation?.title ?? source.title} ↗</a></figcaption>
        </figure>)}
        {missing.map(({task}) => <p key={task.id} className="break-words rounded-md bg-muted/50 px-3 py-2 text-sm">
          <strong>{t(task.status === "running" ? "research.notes.search" : "research.notes.gap")}</strong> · {task.searchAttempts?.at(-1)?.query || task.query}
        </p>)}
      </section>;
    })}
  </article>;
}
