import { BookOpen, ChevronDown, Telescope } from "lucide-react";
import { useI18n } from "@/lib/i18n/provider";
import type { GuidedResearchRuntime } from "@/lib/guided-research-api";
import { reviewTasks } from "@/lib/research-review";

export function ResearchLiveNotes({state}: {state: GuidedResearchRuntime}) {
  const {t} = useI18n();
  const rows = reviewTasks(state);
  const sections = state.outline.filter(section => section.enabled);
  return <article className="min-w-0 rounded-3xl border bg-card p-6 sm:p-10" data-testid="research-live-notes">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="flex items-center gap-3 text-xl font-medium"><Telescope aria-hidden className="size-6" />{t("research.notes.heading")}</h2>
      <span className="rounded-full bg-muted px-3 py-1 text-xs">{t("research.review.count")} {rows.filter(r => r.records.length).length}/{rows.length}</span>
    </header>
    <p className="mt-2 text-sm text-muted-foreground">{t("research.notes.scope")}</p>
    {sections.map((section,index) => {
      const tasks = rows.filter(r => r.task.sectionId === section.id);
      const records = Array.from(new Map(tasks.flatMap(r => r.records).map(source => [source.id, source])).values());
      const missing = tasks.filter(row => !row.records.length);
      return <section key={section.id} className="mt-8 space-y-3">
        <h3 className="flex gap-3 break-words text-lg font-medium"><span className="text-muted-foreground">{String(index+1).padStart(2,"0")}</span>{section.title}</h3>
        <ul className="space-y-1 break-words text-sm leading-6 text-muted-foreground">{section.questions.map((question,i) => <li key={i}>{question}</li>)}</ul>
        {records.length > 0 && <details className="group space-y-3">
          <summary className="flex w-fit max-w-full cursor-pointer list-none items-center gap-2 rounded-full bg-muted px-4 py-2 text-xs font-medium transition-colors hover:bg-accent">
            <BookOpen aria-hidden className="size-4 shrink-0" />{t("research.notes.sources")} · {records.length}
            <ChevronDown aria-hidden className="size-4 shrink-0 group-open:rotate-180" />
          </summary>
          {records.map(source => <figure key={source.id} className="border-l-2 border-primary/40 pl-4 text-sm">
          <blockquote className="break-words leading-6">{source.verifiedExcerpt}</blockquote>
          <figcaption className="mt-1 truncate text-xs text-muted-foreground"><a href={source.url} target="_blank" rel="noreferrer" className="underline underline-offset-4">{source.presentation?.title ?? source.title} ↗</a></figcaption>
        </figure>)}
        </details>}
        {missing.map(({task}) => <p key={task.id} className="break-words rounded-md bg-muted/50 px-3 py-2 text-sm">
          <strong>{t(task.status === "running" ? "research.notes.search" : "research.notes.gap")}</strong> · {task.searchAttempts?.at(-1)?.query || task.query}
        </p>)}
      </section>;
    })}
  </article>;
}
