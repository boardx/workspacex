"use client";
import { useI18n } from "@/lib/i18n/provider";

import * as React from "react";
import type { GuidedResearchRuntime } from "@/lib/guided-research-api";
import { computeSourceInsights, extractHostname } from "@/lib/research-source-insights";

import { sourceIndex } from "./research-source-index";
import { researchReferenceUrl, type ReportReference } from "@/lib/research-report-document";
import { ExternalLink } from "lucide-react";

// Older records may have usable extracts even when the address is malformed.
function sourceRecords(sources: GuidedResearchRuntime["sources"]) {
  return sources.filter(source => source.decision !== "excluded" && !source.addedByUser
    && extractHostname(source.url).replace(/\.$/, "") !== "internal.workspacex.local");
}

export function browsableSources(sources: GuidedResearchRuntime["sources"]) {
  return sourceRecords(sources).filter(source => !!researchReferenceUrl(source.url));
}

function matchingExcerpt(snippets: (string | undefined)[], terms: string[]) {
  // Never write normalized search text back into a quotation.
  const passages = snippets.filter((text): text is string => Boolean(text));
  for (const text of passages) {
    const lower = text.toLowerCase();
    for (const term of terms) {
      const start = lower.indexOf(term);
      if (start < 0) continue;
      return <>{start > 32 && "…"}{text.slice(Math.max(0, start - 32), start)}<mark>{text.slice(start, start + term.length)}</mark>{text.slice(start + term.length, start + term.length + 140)}</>;
    }
  }
  return passages[0]?.slice(0, 280);
}

export function GuidedResearchSourceWorkspace({ state, actions, references, selected, onReturn, onClear }: {
  references?: ReportReference[];
  selected?: ReportReference | null;
  onReturn?: () => void;
  onClear?: () => void;
  state: GuidedResearchRuntime;
  actions: React.ReactNode;
}) {
  const { t, locale } = useI18n();
  const [focused, setFocused] = React.useState<string | null>(null);
  const [expanded, setExpanded] = React.useState<Set<string>>(new Set());
  const toggle = (id: string, open: boolean) => setExpanded(previous => {
    const next = new Set(previous);
    if (open) next.add(id);
    else next.delete(id);
    return next;
  });
  const [filterQuery, setFilterQuery] = React.useState("");
  const [scope, setScope] = React.useState<"all" | "verified" | "summary">("all");
  const [domain, setDomain] = React.useState("");
  const [citationFilter, setCitationFilter] = React.useState("all");
  const [relation, setRelation] = React.useState("all");
  const returnButton = React.useRef<HTMLButtonElement>(null);
  const search = React.useRef<HTMLInputElement>(null);
  const group = React.useId();
  const reset = () => {
    setFilterQuery("");
    setScope("all");
    setDomain("");
    setCitationFilter("all");
    setRelation("all");
    search.current?.focus();
  };
  const descriptionId = React.useId();
  const urls = React.useMemo(() => sourceRecords(state.sources), [state.sources]);
  const domains = [...new Set(urls.map(source => extractHostname(source.url)).filter(Boolean))].sort();

  const insights = React.useMemo(() => computeSourceInsights(urls), [urls]);
  const terms = filterQuery.trim().normalize("NFKC").toLowerCase().split(/\s+/).filter(Boolean);
  const { rows, platforms, questions } = React.useMemo(
    () => sourceIndex(state, urls, references), [state, urls, references]);
  const pinned = selected && references && rows.find(row => row.ref?.url === selected.url);
  const pinnedId = pinned?.source.id;
  React.useEffect(() => {
    if (!pinnedId) return;
    const frame = requestAnimationFrame(() => returnButton.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [pinnedId]);
  const filtering = scope !== "all" || citationFilter !== "all" || relation !== "all" || Boolean(domain) || terms.length > 0;
  const byScope = rows.filter(row => {
    if (references && citationFilter !== "all" && (citationFilter === "cited") !== Boolean(row.ref)) return false;
    if (relation !== "all" && relation !== (row.direct ? "direct" : row.evidence.length ? "context" : "unclassified")) return false;
    if (domain && row.host !== domain) return false;
    return terms.every(term => row.searchText.includes(term));
  });
  const fullCount = byScope.filter(row => row.source.document).length;
  const shown = pinned ? [pinned] : byScope.filter(row => scope === "all" || (scope === "verified") === Boolean(row.source.document));
  const cited = rows.filter(row => row.ref).length;
  const scopeText = [state.brief?.region, state.brief?.timeRange].filter(Boolean).join(" · ");
  const hasEvidence = rows.some(row => row.evidence.length);
  const coverageOptions = [
    ["all", t("research.sources.all"), byScope.length],
    ["verified", t("research.sources.verifiedOnly"), fullCount],
    ["summary", t("studioSuite.research.sourceWorkspace.snippetBadge"), byScope.length - fullCount],
  ] as const;

  const titleCounts = new Map<string, number>();
  for (const source of urls) {
    const title = source.presentation?.title ?? source.title;
    titleCounts.set(title, (titleCounts.get(title) ?? 0) + 1);
  }

  return <section className="space-y-4" data-testid="guided-research-source-workspace" data-reference-layout="research-sources">
    <div className={urls.length > 0 ? "min-w-0" : "sr-only"}>
      <section className="min-w-0 rounded-xl border border-border bg-card p-5" {...(urls.length > 0 ? { "data-testid": "guided-research-source-evidence" } : {})}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-bold">{t("research.sources.heading")}</h2>
          {urls.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground" data-testid="research-source-insights-bar">
              <span className="rounded-full bg-muted px-2.5 py-0.5 font-medium text-foreground">
                {t("studioSuite.research.sourceWorkspace.sourcesCount", { count: insights.activeCount })}
              </span>
              <span className="rounded-full bg-muted px-2.5 py-0.5">
                {t("studioSuite.research.sourceWorkspace.verifiedCount", { count: insights.fullTextVerifiedCount })}
              </span>
              <span className="rounded-full bg-muted px-2.5 py-0.5">
                {t("studioSuite.research.sourceWorkspace.domainsCount", { count: insights.uniqueDomainCount })}
              </span>
            </div>
          )}
        </div>
        {pinned && <div className="mt-3 flex flex-wrap items-center gap-4">
          <button type="button" ref={returnButton} className="min-h-10 rounded-md bg-primary px-4 text-sm text-primary-foreground" onClick={onReturn}>{t("research.sources.return")}</button>
          <button type="button" className="min-h-10 text-sm underline" onClick={onClear}>{t("research.sources.restore")}</button>
        </div>}
        {urls.length > 0 && !pinned && (
          <div className="mt-3">
            <input
              ref={search}
              onKeyDown={event => {
                if (event.key === "Escape" && !event.nativeEvent.isComposing) reset();
              }}
              type="search"
              value={filterQuery}
              onChange={(event) => setFilterQuery(event.target.value)}
              placeholder={t("studioSuite.research.sourceWorkspace.filterPlaceholder")}
              aria-label={t("studioSuite.research.sourceWorkspace.filterAria")}
              data-testid="research-source-filter-input"
              className="min-h-11 w-full rounded-md border border-border bg-background px-3 py-1.5 text-sm placeholder:text-muted-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
            />
            <div className="mt-2 flex flex-wrap items-center gap-x-3 text-sm">
              <div role="radiogroup" aria-label={t("research.sources.coverage")} className="my-1 flex flex-wrap gap-1 rounded-lg bg-muted p-1">
                {coverageOptions.map(([value,label,count]) => <label key={value}
                  className={`flex min-h-9 cursor-pointer items-center gap-1 rounded-md px-2 text-xs has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring ${scope === value ? "bg-background font-semibold shadow-sm" : "text-muted-foreground"}`}>
                  <input type="radio" className="sr-only" name={group} aria-label={label} value={value} checked={scope === value} onChange={() => setScope(value)} />
                  {label} <span className="tabular-nums">{count}</span>
                </label>)}
              </div>
              {references && <select aria-label={t("research.sources.used")} value={citationFilter} onChange={event => setCitationFilter(event.target.value)} className="min-h-9 max-w-full rounded-lg border border-border bg-background px-2">
                <option value="all">{t("research.sources.used")}</option>
                <option value="cited">{t("research.sources.cited")} · {cited}</option>
                <option value="uncited">{t("research.sources.uncited")} · {rows.length - cited}</option>
              </select>}
              {hasEvidence && <select aria-label={t("research.sources.scope")} value={relation} onChange={event => setRelation(event.target.value)} className="min-h-9 max-w-full rounded-lg border border-border bg-background px-2">
                <option value="all">{t("research.sources.scope")}</option>
                <option value="direct">{t("research.sources.direct")}</option>
                <option value="context">{t("research.sources.context")}</option>
                <option value="unclassified">{t("research.sources.unclassified")}</option>
              </select>}
              {(domains.length > 1 || domain) && <select aria-label={t("research.sources.site")} className="min-h-9 max-w-full rounded-lg border border-border bg-background px-2" value={domain} onChange={e => setDomain(e.target.value)}>
                <option value="">{t("research.sources.sites")}</option>
                {domains.map(host => <option key={host} value={host}>{host}</option>)}
              </select>}
              <span role="status" className="text-muted-foreground">
                {filtering && (shown.length ? t("research.sources.matches") + " " + shown.length + " / " + urls.length : t("research.sources.none"))}
              </span>
              {filtering && <button type="button" className="min-h-10 underline underline-offset-4" onClick={reset}>{t("research.sources.reset")}</button>}
            </div>
          </div>
        )}
        {urls.length > 0 && <details className="mt-2 text-xs leading-6 text-muted-foreground" open={pinned ? true : undefined}>
          <summary className="cursor-pointer">{t("research.sources.sourceStatus")}{scopeText && <span> · {t("research.sources.scopeHint", { scope: scopeText })}</span>}</summary>
          <p>{t("research.sources.verification")}</p>
          {references && <p>{t("research.sources.referenceGap")}</p>}
          {Array.from(platforms.values()).some(n => n > 1) && <p>{t("research.sources.platformHint")}</p>}
        </details>}
        <ol aria-label={t("research.sources.acquired")} aria-live="polite" aria-relevant="additions" className="mt-4 space-y-1">
          {shown.map(({ source, title, ref, index, host, platform, evidence, checkYear, indexPage, url, summary }) => {
            const count = platforms.get(platform) ?? 0;
            const duplicate = (titleCounts.get(title) ?? 0) > 1;
            const linkable = Boolean(url);
            const detailId = descriptionId + "-" + encodeURIComponent(source.id);
            const open = Boolean(pinned) || expanded.has(source.id);
            const preview = matchingExcerpt([...evidence.map(item => item.quote), source.verifiedExcerpt,
              source.document?.summary, source.content, source.presentation?.summary], terms);
            const date = new Date(source.document?.retrievedAt || source.retrievedAt);
            const excerpt = source.verifiedExcerpt;
            const hasFullText = Boolean(source.document);
            return <li key={source.id} className="flex min-w-0 gap-3 py-3 text-sm">
            {references ? (ref ? <span className="mt-1 inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-md bg-primary/10 px-1 font-medium tabular-nums text-primary" aria-label={t("research.sources.number", { n: ref.number })}>{ref.number}</span>
              : <span className="mt-1 min-w-6 shrink-0 text-center text-muted-foreground" title={t("research.sources.notUsed")}>—</span>)
              : <span className="shrink-0 text-muted-foreground">{index + 1}.</span>}
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                {linkable ? <a href={source.url} title={source.document?.summary ?? source.presentation?.summary ?? source.content} target="_blank" rel="noopener noreferrer"
                  data-testid={`research-source-description-${source.id}`}
                  onClick={(event) => { if (event.detail > 0 && !("pointerType" in event.nativeEvent && event.nativeEvent.pointerType === "touch") && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) { event.preventDefault(); setFocused(source.id); } }}
                  onFocus={event => { if (event.currentTarget.matches(":focus-visible")) setFocused(source.id); }} onBlur={() => setFocused(null)}
                  onKeyDown={event => { if (event.key === "Escape") { setFocused(null); toggle(source.id, false); } }}
                  aria-describedby={focused === source.id || open ? detailId : undefined}
                  onDoubleClick={event => { if (!event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) window.open(source.url, "_blank", "noopener,noreferrer"); }}
                  className="min-w-0 [overflow-wrap:anywhere] rounded-sm font-medium leading-relaxed underline-offset-4 transition-colors hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
                  {title}{duplicate && <span className="sr-only"> ({host || index + 1})</span>}
                </a> : <span className="font-medium [overflow-wrap:anywhere]">{title}</span>}
                {host && (
                  <span className="rounded bg-muted px-1.5 py-0.5 text-11 text-muted-foreground">
                    {host}
                  </span>
                )}
                <span
                  data-testid={`research-source-badge-${source.id}`}
                  className={`rounded px-1.5 py-0.5 text-11 font-medium ${hasFullText ? "bg-muted text-success" : "bg-muted text-warning"}`}
                >
                  {hasFullText ? t("studioSuite.research.sourceWorkspace.verifiedBadge") : t("studioSuite.research.sourceWorkspace.snippetBadge")}
                </span>
                {linkable && <a
                  href={source.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid={`research-source-open-${source.id}`}
                  aria-label={t("research.sources.newTab", { title })}
                  title={t("research.sources.newTab", { title })}
                  className="inline-flex size-9 shrink-0 items-center justify-center rounded-full text-primary transition-colors hover:bg-muted focus-visible:outline-ring"
                >
                  <ExternalLink className="size-4" aria-hidden />
                </a>}
              {!pinned && <button type="button" className="ml-auto inline-flex min-h-9 items-center text-xs text-primary underline" aria-expanded={open} aria-controls={open ? detailId : undefined}
              onKeyDown={e => { if (e.key === "Escape" && open) toggle(source.id, false); }}
              aria-label={t("research.sources.description", { title: source.presentation?.title ?? source.title })}
              onClick={() => toggle(source.id, !open)}>{t("research.sources.summary")}</button>}
              </div>
              {title !== source.title && !open && focused !== source.id && <p className="line-clamp-1 select-all break-words text-xs text-muted-foreground">{t("research.sources.original")} · {source.title}</p>}
              {references && !ref && <span className="text-xs text-muted-foreground">{t("research.sources.notUsed")}</span>}
              {count > 1 && <span className="mr-2 block text-xs text-muted-foreground">{t("research.sources.platform", { site: platform, n: count })}</span>}
              {checkYear && <p className="mt-1 text-xs text-warning">{t("research.sources.dateCheck")}</p>}
              {indexPage && <p className="mt-1 text-xs text-warning">{t("research.sources.indexPage")}</p>}
              {!open && focused !== source.id && preview && <p className="mt-1 line-clamp-1 break-words text-sm text-muted-foreground">{preview}</p>}
              {(focused === source.id || open) && <div id={detailId} className="mt-1 break-words text-sm leading-relaxed text-muted-foreground">
                {title !== source.title && <span className="mb-1 block select-all font-medium">{t("research.sources.original")} · {source.title}</span>}
                <p>{summary}</p>
                <p className="mt-1 text-xs">{Number.isNaN(date.valueOf()) ? t("research.sources.dateUnknown") : t("research.sources.retrieved", { date: date.toLocaleDateString(locale) })}</p>
                {!hasFullText && <p className="text-xs">{t("research.sources.snippetHint")}</p>}
                {evidence.map((item, i) => <blockquote key={i} className="mt-3 border-l-2 border-primary/30 pl-3">
                  <p className="text-xs font-medium text-foreground">{t(item.relevance === "direct" ? "research.sources.direct" : "research.sources.context")} · {questions.get(item.questionId) || state.outline.find(section => section.id === item.sectionId)?.title || t("research.sources.quote")}</p>
                  {item.quote}
                </blockquote>)}
                {excerpt && excerpt !== summary && !evidence.some(item => item.quote === excerpt) && <span className="mt-2 block border-l-2 border-border pl-3">{excerpt}</span>}
                {source.documentError && !source.document && <span className="mt-1 block">{t("research.sources.fullTextUnavailable")}</span>}
                {linkable && <span className="mt-1 hidden [@media(pointer:fine)]:block">{t("research.sources.doubleClick")}</span>}
              </div>}</div>
          </li>; })}
        </ol>
      </section>
    </div>
    {actions && <div className="flex flex-wrap gap-2" data-testid="guided-research-source-actions">{actions}</div>}
  </section>;
}
