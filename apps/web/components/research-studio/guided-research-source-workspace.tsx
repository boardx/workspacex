"use client";
import { useI18n } from "@/lib/i18n/provider";

import * as React from "react";
import type { GuidedResearchRuntime } from "@/lib/guided-research-api";
import { computeSourceInsights, extractHostname } from "@/lib/research-source-insights";

export function GuidedResearchSourceWorkspace({ state, actions }: {
  state: GuidedResearchRuntime;
  actions: React.ReactNode;
}) {
  const { t } = useI18n();
  const [focused, setFocused] = React.useState<string | null>(null);
  const [expanded, setExpanded] = React.useState<string | null>(null);
  const [filterQuery, setFilterQuery] = React.useState("");
  const [verifiedOnly, setVerifiedOnly] = React.useState(false);
  const search = React.useRef<HTMLInputElement>(null);
  const reset = () => {
    setFilterQuery("");
    setVerifiedOnly(false);
    search.current?.focus();
  };
  const descriptionId = React.useId();
  const urls = state.sources.filter((source) => source.decision !== "excluded"
    && source.addedByUser !== true
    && !source.url.startsWith("https://internal.workspacex.local/"));

  const insights = React.useMemo(() => computeSourceInsights(urls), [urls]);
  const terms = filterQuery.trim().normalize("NFKC").toLowerCase().split(/\s+/).filter(Boolean);
  const filtering = verifiedOnly || terms.length > 0;
  const filteredUrls = urls.filter(source => {
    if (verifiedOnly && !source.document) return false;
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
                <input type="checkbox" checked={verifiedOnly} onChange={e => setVerifiedOnly(e.target.checked)} />
                {t("research.sources.verifiedOnly")}
              </label>
              <span role="status" className="text-muted-foreground">
                {filtering && (filteredUrls.length ? t("research.sources.matches") + " " + filteredUrls.length + " / " + urls.length : t("research.sources.none"))}
              </span>
              {filtering && <button type="button" className="min-h-10 underline underline-offset-4" onClick={reset}>{t("research.sources.reset")}</button>}
            </div>
          </div>
        )}
        <ol aria-label={t("research.sources.acquired")} aria-live="polite" aria-relevant="additions" className="mt-4 space-y-3">
          {filteredUrls.map((source, index) => {
            const title = source.presentation?.title ?? source.title;
            const duplicate = (titleCounts.get(title) ?? 0) > 1;
            const host = extractHostname(source.url);
            const hasFullText = Boolean(source.document);
            return <li key={source.id} className="flex min-w-0 gap-3 text-sm">
            <span className="shrink-0 text-muted-foreground">{positions.get(source.id)}.</span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <a href={source.url} title={source.document?.summary ?? source.presentation?.summary ?? source.content} target="_blank" rel="noopener noreferrer"
                  data-testid={`research-source-description-${source.id}`}
                  onClick={(event) => { if (event.detail > 0 && !("pointerType" in event.nativeEvent && event.nativeEvent.pointerType === "touch") && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) { event.preventDefault(); setFocused(source.id); } }}
                  onFocus={event => { if (event.currentTarget.matches(":focus-visible")) setFocused(source.id); }} onBlur={() => setFocused(null)}
                  onKeyDown={event => { if (event.key === "Escape") setFocused(null); }}
                  aria-describedby={focused === source.id || expanded === source.id ? `${descriptionId}-${index}` : undefined}
                  onDoubleClick={event => { if (!event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) window.open(source.url, "_blank", "noopener,noreferrer"); }}
                  className="min-w-0 [overflow-wrap:anywhere] rounded-sm font-medium leading-relaxed underline-offset-4 transition-colors hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
                  {title}{duplicate && <span className="text-muted-foreground"> ({new URL(source.url).host})</span>}
                </a>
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
                <a
                  href={source.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid={`research-source-open-${source.id}`}
                  aria-label={`Open ${title}`}
                  className="text-11 text-primary underline underline-offset-2 transition-colors hover:text-primary/80"
                >
                  ↗
                </a>
              </div>
              <button type="button" className="inline-flex min-h-9 items-center text-xs text-primary underline" aria-expanded={expanded === source.id}
              aria-label={t("research.sources.description", { title: source.presentation?.title ?? source.title })}
              onClick={() => setExpanded(current => current === source.id ? null : source.id)}>{t("research.sources.summary")}</button>
              {(focused === source.id || expanded === source.id) && <p id={`${descriptionId}-${index}`} className="mt-1 break-words text-xs text-muted-foreground">{source.document?.summary ?? source.presentation?.summary ?? source.content}
                {source.documentError && !source.document && <span className="mt-1 block">{t("research.sources.fullTextUnavailable")}</span>}
                <span className="mt-1 hidden [@media(pointer:fine)]:block">{t("research.sources.doubleClick")}</span>
              </p>}</div>
          </li>; })}
        </ol>
      </section>
    </div>
    {actions && <div className="flex flex-wrap gap-2" data-testid="guided-research-source-actions">{actions}</div>}
  </section>;
}
