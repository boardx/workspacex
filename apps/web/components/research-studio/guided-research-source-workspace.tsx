"use client";
import { useI18n } from "@/lib/i18n/provider";

import * as React from "react";
import type { GuidedResearchRuntime } from "@/lib/guided-research-api";

export function GuidedResearchSourceWorkspace({ state, actions }: {
  state: GuidedResearchRuntime;
  actions: React.ReactNode;
}) {
  const { t } = useI18n();
  const [focused, setFocused] = React.useState<string | null>(null);
  const [expanded, setExpanded] = React.useState<string | null>(null);
  const descriptionId = React.useId();
  const urls = state.sources.filter((source) => source.decision !== "excluded"
    && source.addedByUser !== true
    && !source.url.startsWith("https://internal.workspacex.local/"));

  const titleCounts = new Map<string, number>();
  for (const source of urls) {
    const title = source.presentation?.title ?? source.title;
    titleCounts.set(title, (titleCounts.get(title) ?? 0) + 1);
  }

  return <section className="space-y-4" data-testid="guided-research-source-workspace" data-reference-layout="research-sources">
    <div className={urls.length > 0 ? "min-w-0" : "sr-only"}>
      <section className="min-w-0 rounded-xl border border-border bg-card p-5" {...(urls.length > 0 ? { "data-testid": "guided-research-source-evidence" } : {})}>
        <h2 className="text-lg font-bold">{t("research.sources.heading")}</h2>
        <ol aria-label={t("research.sources.acquired")} aria-live="polite" aria-relevant="additions" className="mt-4 space-y-3">
          {urls.map((source, index) => {
            const title = source.presentation?.title ?? source.title;
            const duplicate = (titleCounts.get(title) ?? 0) > 1;
            return <li key={source.id} className="flex min-w-0 gap-3 text-sm">
            <span className="shrink-0 text-muted-foreground">{index + 1}.</span>
            <div className="min-w-0"><a href={source.url} title={source.document?.summary ?? source.presentation?.summary ?? source.content} target="_blank" rel="noopener noreferrer"
              data-testid={`research-source-description-${source.id}`}
              onClick={(event) => { if (event.detail > 0 && !("pointerType" in event.nativeEvent && event.nativeEvent.pointerType === "touch") && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) { event.preventDefault(); setFocused(source.id); } }}
              onFocus={event => { if (event.currentTarget.matches(":focus-visible")) setFocused(source.id); }} onBlur={() => setFocused(null)}
              onKeyDown={event => { if (event.key === "Escape") setFocused(null); }}
              aria-describedby={focused === source.id || expanded === source.id ? `${descriptionId}-${index}` : undefined}
              onDoubleClick={event => { if (!event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) window.open(source.url, "_blank", "noopener,noreferrer"); }}
              className="break-words rounded-sm font-medium leading-relaxed underline-offset-4 transition-colors hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
              {title}{duplicate && <span className="text-muted-foreground"> ({new URL(source.url).host})</span>}
            </a><button type="button" className="ml-2 hidden min-h-8 items-center text-xs text-primary underline [@media(any-pointer:coarse)]:inline-flex" aria-expanded={expanded === source.id}
              aria-label={t("research.sources.description", { title: source.presentation?.title ?? source.title })}
              onClick={() => setExpanded(current => current === source.id ? null : source.id)}>{t("research.sources.summary")}</button>
              {(focused === source.id || expanded === source.id) && <p id={`${descriptionId}-${index}`} className="mt-1 break-words text-xs text-muted-foreground">{source.document?.summary ?? source.presentation?.summary ?? source.content}
                {source.documentError && !source.document && <span className="mt-1 block">{t("research.sources.fullTextUnavailable")}</span>}
                <span className="mt-1 hidden [@media(hover:hover)_and_(pointer:fine)]:block">{t("research.sources.doubleClick")}</span>
              </p>}</div>
          </li>; })}
        </ol>
      </section>
    </div>
    {actions && <div className="flex flex-wrap gap-2" data-testid="guided-research-source-actions">{actions}</div>}
  </section>;
}
