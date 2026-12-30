"use client";

import * as React from "react";
import { useI18n } from "@/lib/i18n/provider";
import type { ThreadCard } from "@/lib/live-chat";
import { readChatAgentRun } from "@/lib/chat-workbench/read-chat-agent-run";
import { describeAgentRunFailure } from "@/lib/agent-run";
import { readThreadDetails, type SearchFilter, type useThreadDiscovery } from "./thread-discovery";
import { shortTime } from "./thread-list-shell";
import { displayThreadTitle } from "@/lib/thread-title-display";

type Discovery = ReturnType<typeof useThreadDiscovery>;

export function ThreadDiscoveryRow({ card, discovery, filter, searching, onMatch, children }: {
  card: ThreadCard;
  discovery: Discovery;
  filter: SearchFilter;
  searching: boolean;
  onMatch: (id: string) => void;
  children: React.ReactNode;
}) {
  const { t, locale } = useI18n();
  const { owner } = discovery;
  const found = discovery.data.get(card.id);
  const [preview, setPreview] = React.useState(false);
  const row = React.useRef<HTMLDivElement>(null);
  const [inView, setInView] = React.useState(false);
  React.useEffect(() => {
    if (!searching) {
      setPreview(false);
      return;
    }
    if (!row.current || typeof IntersectionObserver === "undefined") {
      setInView(true);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) {
        setInView(true);
        observer.disconnect();
      }
    });
    observer.observe(row.current);
    return () => observer.disconnect();
  }, [searching]);
  const [hover, setHover] = React.useState(false);
  const [info, setInfo] = React.useState<{ first?: string; latest?: string; failure?: string }>();
  const [failed, setFailed] = React.useState(false);
  const delay = React.useRef<number>();
  const title = displayThreadTitle(card.title) ?? "";
  const truncated = /(?:…|\.\.\.)$/u.test(title.trim());
  const showTitle = hover && (truncated || title.length > 14);
  function reveal() {
    window.clearTimeout(delay.current);
    delay.current = window.setTimeout(() => setHover(true), 400);
  }
  function dismiss() {
    window.clearTimeout(delay.current);
    setHover(false);
  }
  React.useEffect(() => () => window.clearTimeout(delay.current), []);
  const needSummary = card.status === "failed" && searching && inView;
  const readTitle = showTitle && truncated;
  React.useEffect(() => {
    if (!owner.bearer || !(readTitle || preview || needSummary)) return;
    const abort = new AbortController();
    const { signal } = abort;
    setFailed(false);
    async function load() {
      // A legacy title lookup stops at the first question. It cannot serve as a latest-message preview.
      const details = found?.hits.length ? found : await readThreadDetails(card.id, owner, signal, "", !(preview || needSummary));
      if (signal.aborted) return;
      setInfo(previous => ({ ...previous, first: details.first, latest: details.latest }));
      if (!needSummary) return;
      const run = details.run ? await readChatAgentRun(details.run, owner.bearer, signal) : null;
      if (signal.aborted) return;
      const failure = run?.threadId === card.id && run.status === "failed"
        ? describeAgentRunFailure(run.error, run.failureReason, locale) : t("chatEntry.failedUnknown");
      setInfo(previous => ({ ...previous, failure }));
    }
    void load().catch(() => { if (!signal.aborted) setFailed(true); });
    return () => abort.abort();
  }, [card.id, card.lastActivityAt, found, locale, needSummary, owner, preview, readTitle, t]);

  const full = new Date(card.lastActivityAt);
  const stamp = Number.isNaN(full.getTime()) ? card.lastActivityAt : full.toLocaleString(locale);
  const previews = found?.hits ?? [];
  return <div ref={row} className="relative min-w-0" data-testid="thread-discovery-row"
    onPointerEnter={reveal} onPointerDown={reveal} onPointerLeave={dismiss} onPointerCancel={dismiss}
    onFocus={event => { if (event.target.matches('[data-selected]')) reveal(); }} onBlur={dismiss}>
    {children}
    {showTitle && <div role="tooltip" data-testid="thread-full-title"
      className="pointer-events-none absolute inset-x-1 top-9 z-10 rounded-control bg-inverse px-2 py-1 text-12 text-inverse-foreground shadow-md [overflow-wrap:anywhere]">
      {(truncated && (info?.first || found?.first)) || title}
      <span className="mt-1 block text-11">{stamp}</span>
    </div>}
    {searching && <div className="ml-3 mr-2 space-y-1 pb-2 text-12 text-muted-foreground">
      <div className="flex flex-wrap items-center justify-between gap-x-2">
        <time dateTime={card.lastActivityAt} title={stamp} aria-label={stamp}>{shortTime(card.lastActivityAt)}</time>
        <button type="button" data-testid="thread-preview-toggle" aria-expanded={preview}
          className="transition-colors duration-fast min-h-6 rounded-control px-1 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => setPreview(!preview)}>
          {t(preview ? "chatEntry.closePreview" : "chatEntry.preview")}
        </button>
      </div>
      {previews.map(hit => <button key={hit.id} type="button" data-testid="thread-message-hit"
        className="transition-colors duration-fast block min-h-6 w-full rounded-control p-1 text-left text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [overflow-wrap:anywhere]"
        onClick={() => onMatch(hit.id)}>{hit.text}</button>)}
      {needSummary && <p data-testid="thread-failure-reason">{info?.failure ?? t(failed ? "chatEntry.failedUnknown" : "ui.loading")}</p>}
      {filter === "files" && found?.files && <p data-testid="thread-file-summary">{t("chatEntry.fileSummary", found.files)}</p>}
      {preview && <p data-testid="thread-recent-preview" className="line-clamp-3 [overflow-wrap:anywhere]">
        {failed ? t("chatEntry.previewError") : (found?.hits.length ? found.latest : info?.latest) || t(info ? "chatEntry.emptyPreview" : "ui.loading")}
      </p>}
    </div>}
  </div>;
}
