import { extractHostname } from "@/lib/research-source-insights";
import { ChevronDown, Sparkles } from "lucide-react";
import { useI18n } from "@/lib/i18n/provider";
import type { GuidedResearchRuntime } from "@/lib/guided-research-api";
import { reviewTasks } from "@/lib/research-review";
import { browsableSources } from "./guided-research-source-workspace";

function noteSources(records: GuidedResearchRuntime["sources"], shown: Set<string>) {
  const websites = new Set<string>();
  const browsable = new Set(browsableSources(records));
  const entries = records.map(source => {
    const host = browsable.has(source) ? extractHostname(source.url) : "";
    const repeat = websites.has(host);
    if (host) websites.add(host);
    return { source, host, repeat };
  });
  // Show one page from each site first without disturbing the order of its other pages.
  entries.sort((a, b) => Number(a.repeat) - Number(b.repeat));
  const highlights: string[] = [];
  for (const {source} of entries) {
    const summary = source.presentation?.summary.trim();
    if (!summary) continue;
    const key = summary.normalize("NFKC").replace(/\s+/g, " ");
    if (shown.has(key)) continue;
    shown.add(key);
    highlights.push(summary);
    if (highlights.length === 2) break;
  }
  return { entries, highlights, domainCount: websites.size };
}

export function ResearchLiveNotes({state}: {state: GuidedResearchRuntime}) {
  const shownSummaries = new Set<string>();
  const {t} = useI18n();
  const rows = reviewTasks(state);
  const sections = state.outline.filter(section => section.enabled);
  const updates = state.activity?.filter(event => event.executionVersion === state.version && event.summary.trim()) ?? [];
  const events = updates.filter((item, i) => item.summary.trim() !== updates[i - 1]?.summary.trim());
  const active = rows.filter(row => sections.some(section => section.id === row.task.sectionId));
  const pending = state.busy && !state.errorCode && state.controlStatus !== "paused" && Date.parse(state.leaseUntil ?? "") > Date.now() && !state.sources.length;
  return <article className="min-w-0 py-5" data-testid="research-live-notes">
    <h2 className="sr-only">{t("research.notes.heading")}</h2>
    {pending && !updates.length ? <div role="status">
      <p className="mb-4 text-sm text-muted-foreground">{t("research.notes.pending")}</p>
      {Array.from({length: Math.min(4, sections.length || 1)}, (_, row) => <div key={row} className="mb-7 ml-2 space-y-2 border-l pl-6" aria-hidden>
        {["w-1/2","w-full","w-full","w-3/5"].map((width,i) => <div key={i} className={`h-3 rounded-full bg-muted motion-safe:animate-pulse ${width}`} />)}
      </div>)}
    </div> : <>
    {!events.length && !active.some(row => row.records.length || row.task.status === "running" || row.task.status === "failed") &&
      <p role="status" className="py-4 text-sm text-muted-foreground">{t("research.notes.empty")}</p>}
    {events.length > 1 && <details className="text-sm text-muted-foreground">
      <summary className="cursor-pointer py-2">{t("research.notes.older")} · {events.length - 1}</summary>
      <ol className="max-h-48 space-y-2 overflow-auto overscroll-contain break-words">{events.slice(0,-1).map((event,i) => <li key={i}>{event.summary}</li>)}</ol>
    </details>}
    {events.length > 0 && <p className="break-words text-sm leading-6 text-muted-foreground">{events.at(-1)?.summary}</p>}
    {sections.map(section => {
      const tasks = rows.filter(r => r.task.sectionId === section.id);
      const records = Array.from(new Map(tasks.flatMap(r => r.records).map(source => [source.id, source])).values());
      const searches = [...new Set(tasks.flatMap(({task}) => task.searchAttempts?.map(attempt => attempt.query.trim()).filter(Boolean) ?? []))];
      const missing = tasks.filter(row => !row.records.length && row.task.status === "running").slice(0, 1);
      const failed = tasks.filter(row => row.task.status === "failed" && !row.records.length);
      if (!records.length && !missing.length && !failed.length) return null;
      const { entries, highlights, domainCount } = noteSources(records, shownSummaries);
      return <section key={section.id} className="ml-2 mt-8 space-y-3 border-l pl-6">
        <h3 className="relative break-words font-semibold"><Sparkles aria-hidden className="absolute -left-[34px] top-0 size-5 bg-card" />{section.title}</h3>

        {highlights.map(summary => <p key={summary} className="break-words leading-7">{summary}</p>)}
        {domainCount > 0 && <ul aria-label={t("research.sources.acquired")} className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,270px),1fr))] gap-2">
          {entries.map(({ source, host }) => {
            if (!host) return null;
            const title = source.presentation?.title || source.title;
            return <li key={source.id} className="min-w-0"><a href={source.url} title={t("research.sources.newTab", {title})} target="_blank" rel="noopener noreferrer"
              className="research-chip flex h-full items-center gap-3 rounded-2xl px-3 py-2 text-sm transition-colors hover:bg-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
              <span aria-hidden className="grid size-6 shrink-0 place-items-center rounded-full bg-card uppercase">{host[0]}</span>
              <span className="min-w-0">
                <span className="block break-all text-xs text-muted-foreground">{host}</span>
                <span className="line-clamp-2 [overflow-wrap:anywhere]">{title}</span>
              </span>
            </a></li>;
          })}
        </ul>}
        {(records.length > 0 || searches.length > 0) && <details className="group space-y-3">
          <summary className="flex min-h-10 w-fit max-w-full cursor-pointer list-none flex-wrap items-center gap-2 text-xs text-muted-foreground">
            {records.length > 0 && <span>{t("research.sources.count", { count: records.length })}</span>}
            {domainCount > 0 && <><span aria-hidden>·</span><span>{t("research.notes.domains", { count: domainCount })}</span></>}
            <span className="flex items-center gap-1 rounded-full research-chip px-3 py-2 font-medium transition-colors hover:bg-accent">
              {records.length ? t("research.notes.sources") : t("research.notes.queries") + " · " + searches.length}
              <ChevronDown aria-hidden className="size-4 shrink-0 group-open:rotate-180" />
            </span>
          </summary>
          <div className="max-h-[48dvh] space-y-4 overflow-auto overscroll-contain">
          {entries.map(({source, host}) => (
            <figure key={source.id} className="space-y-1 border-l-2 border-primary/40 pl-4 text-sm">
              <figcaption className="break-words font-medium">{host ? <>
                <a href={source.url} target="_blank" rel="noopener noreferrer" className="text-primary transition-colors hover:underline">{source.title}</a>
                <span className="ml-2 break-all text-xs text-muted-foreground">{host}</span>
              </> : source.title}</figcaption>
              <blockquote className="break-words leading-6 text-muted-foreground">{source.verifiedExcerpt}</blockquote>
            </figure>
          ))}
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
