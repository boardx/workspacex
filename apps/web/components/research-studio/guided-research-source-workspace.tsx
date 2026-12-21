"use client";
import { useI18n } from "@/lib/i18n/provider";

import * as React from "react";
import type { GuidedResearchRuntime } from "@/lib/guided-research-api";
import { computeSourceInsights, extractHostname } from "@/lib/research-source-insights";

import { researchReferenceUrl } from "@/lib/research-report-document";
import { ExternalLink } from "lucide-react";

// Older records may have usable extracts even when the address is malformed.
function sourceRecords(sources: GuidedResearchRuntime["sources"]) {
  return sources.filter(source => source.decision !== "excluded" && !source.addedByUser
    && extractHostname(source.url).replace(/\.$/, "") !== "internal.workspacex.local");
}

export function browsableSources(sources: GuidedResearchRuntime["sources"]) {
  return sourceRecords(sources).filter(source => !!researchReferenceUrl(source.url));
}

export function GuidedResearchSourceWorkspace({ state, actions }: {
  state: GuidedResearchRuntime;
  actions: React.ReactNode;
}) {
  const { t } = useI18n();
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
  const search = React.useRef<HTMLInputElement>(null);
  const reset = () => {
    setFilterQuery("");
    setScope("all");
    setDomain("");
    search.current?.focus();
  };
  const descriptionId = React.useId();
  const urls = React.useMemo(() => sourceRecords(state.sources), [state.sources]);
  const domains = [...new Set(urls.map(source => extractHostname(source.url)).filter(Boolean))].sort();

  const insights = React.useMemo(() => computeSourceInsights(urls), [urls]);
  const terms = filterQuery.trim().normalize("NFKC").toLowerCase().split(/\s+/).filter(Boolean);
  const filtering = scope !== "all" || Boolean(domain) || terms.length > 0;
  const filteredUrls = urls.filter(source => {
    if (scope !== "all" && (scope === "verified") !== Boolean(source.document)) return false;
    if (domain && extractHostname(source.url) !== domain) return false;
    if (!terms.length) return true;
    const text = [source.title, source.presentation?.title, source.url, source.document?.summary,
      source.presentation?.summary, source.content, source.verifiedExcerpt].join(" ").normalize("NFKC").toLowerCase();
    return terms.every(term => text.includes(term));
  });
  const positions = new Map(urls.map((source, index) => [source.id, index + 1]));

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
        {urls.length > 0 && (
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
              <label className="flex min-h-10 cursor-pointer items-center gap-2">
                <input type="checkbox" checked={scope === "verified"} onChange={e => setScope(e.target.checked ? "verified" : "all")} />
                {t("research.sources.verifiedOnly")}
              </label>
              <label className="flex min-h-10 cursor-pointer items-center gap-2">
                <input type="checkbox" checked={scope === "summary"} onChange={e => setScope(e.target.checked ? "summary" : "all")} />
                {t("studioSuite.research.sourceWorkspace.snippetBadge")}
              </label>
              {(domains.length > 1 || domain) && <select aria-label={t("research.sources.site")} className="min-h-9 max-w-full rounded-lg border border-border bg-background px-2" value={domain} onChange={e => setDomain(e.target.value)}>
                <option value="">{t("research.sources.sites")}</option>
                {domains.map(host => <option key={host} value={host}>{host}</option>)}
              </select>}
              <span role="status" className="text-muted-foreground">
                {filtering && (filteredUrls.length ? t("research.sources.matches") + " " + filteredUrls.length + " / " + urls.length : t("research.sources.none"))}
              </span>
              {filtering && <button type="button" className="min-h-10 underline underline-offset-4" onClick={reset}>{t("research.sources.reset")}</button>}
            </div>
          </div>
        )}
        <ol aria-label={t("research.sources.acquired")} aria-live="polite" aria-relevant="additions" className="mt-4 space-y-3">
          {filteredUrls.map((source) => {
            const title = source.presentation?.title ?? source.title;
            const duplicate = (titleCounts.get(title) ?? 0) > 1;
            const linkable = !!researchReferenceUrl(source.url);
            const host = linkable && extractHostname(source.url);
            const detailId = descriptionId + "-" + encodeURIComponent(source.id);
            const open = expanded.has(source.id);
            const summary = source.document?.summary ?? source.presentation?.summary ?? source.content;
            const excerpt = source.verifiedExcerpt;
            const hasFullText = Boolean(source.document);
            return <li key={source.id} className="flex min-w-0 gap-3 text-sm">
            <span className="shrink-0 text-muted-foreground">{positions.get(source.id)}.</span>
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
                  {title}{duplicate && <span className="sr-only"> ({host || positions.get(source.id)})</span>}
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
              </div>
              <button type="button" className="inline-flex min-h-9 items-center text-xs text-primary underline" aria-expanded={open} aria-controls={open ? detailId : undefined}
              onKeyDown={e => { if (e.key === "Escape" && open) toggle(source.id, false); }}
              aria-label={t("research.sources.description", { title: source.presentation?.title ?? source.title })}
              onClick={() => toggle(source.id, !open)}>{t("research.sources.summary")}</button>
              {(focused === source.id || open) && <p id={detailId} className="mt-1 break-words text-sm leading-relaxed text-muted-foreground">
                {title !== source.title && <span className="mb-1 block font-medium">{source.title}</span>}
                {summary}
                {excerpt && excerpt !== summary && <span className="mt-2 block border-l-2 border-border pl-3">{excerpt}</span>}
                {source.documentError && !source.document && <span className="mt-1 block">{t("research.sources.fullTextUnavailable")}</span>}
                {linkable && <span className="mt-1 hidden [@media(pointer:fine)]:block">{t("research.sources.doubleClick")}</span>}
              </p>}</div>
          </li>; })}
        </ol>
      </section>
    </div>
    {actions && <div className="flex flex-wrap gap-2" data-testid="guided-research-source-actions">{actions}</div>}
  </section>;
}
