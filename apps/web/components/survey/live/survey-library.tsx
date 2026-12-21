"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { SurveyRuntime } from "@repo/contracts/survey-runtime";
import { ApiError } from "@/lib/api-client";
import { surveyRuntimeMessages } from "@/lib/survey/runtime-error-copy";
import {
  filterLibrary, readLibraryRows, STATUS_ORDER, summarizeSurvey, type LibraryResponseFilter, type LibrarySearchScope,
} from "@/lib/survey/library-rows";
import { useLibraryShare } from "./survey-library-share";
import {
  ArrowDownWideNarrow, Clock3, FileText,
  MoreHorizontal, Plus, RefreshCw, Search, X,
} from "lucide-react";
import { surveyRequest, unwrapSurveyCollectionPayload } from "@/lib/survey/runtime-client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { TagFilterBar } from "@/components/ui/tag-filter-bar";
import { aggregateTags, sameTag, type TagMatchMode } from "@/lib/tag-utils";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/menu";
import { RESOURCE_PAGE_CLASS, ResourcePageHeader, ResourceCard, ResourceCardTags } from "@/components/ui/resource-card";
import { ProjectBreadcrumb, withProjectId } from "@/components/project/project-breadcrumb";
import { linkProjectResource } from "@/lib/live-project-resources";
import { hasPendingAiImport } from "@/lib/survey/pending-ai-import";
import { useCollectionClock } from "@/lib/survey/use-collection-clock";
import type { MessageKey } from "@/lib/i18n/messages";
import { surveyPath } from "@/lib/survey/paths";
import { encodeSurveyCreationDraft } from "@/lib/survey/creation-draft";
import { CreateSurveyDialog } from "./create-survey-dialog";
import { SurveyLibraryNav } from "../library/survey-library-nav";
import { useI18n } from "@/lib/i18n/provider";
import { displaySurveyMessage, surveyErrorMessage, type SurveyDisplayMessage } from "@/lib/survey/display-message";
import { useOptionalSession } from "@/components/session/session-provider";
import {
  createGuestSurvey,
  deleteGuestSurvey,
  isGuestWorkspaceSession,
  listGuestSurveys,
} from "@/lib/guest-workspace-store";

function LibraryLoading() {
  const { t } = useI18n();
  return (
    <div role="status" aria-label={t("survey.library.loading")} data-testid="survey-library-loading" className="divide-y divide-border rounded-card border border-border bg-card">
      {Array.from({ length: 4 }).map((_, index) => (
        <div key={index} className="space-y-3 p-4 motion-safe:animate-pulse">
          <div className="h-4 w-1/3 rounded bg-muted" />
          <div className="h-3 w-2/3 rounded bg-muted" />
        </div>
      ))}
    </div>
  );
}

const PAGE_SIZE = 30;
function SurveyRow({
  row, status, busy, allowCopy, question, href, onOpen, onRemove, onPublish, onResponses, onReport,
}: {
  row: ReturnType<typeof summarizeSurvey>;
  status: MessageKey | null;
  busy: boolean;
  allowCopy: boolean;
  question?: string;
  href: string;
  onOpen: () => void;
  onRemove: () => void;
  onPublish: () => void;
  onResponses: () => void;
  onReport: () => void;
}) {
  const { t, locale } = useI18n();
  const { item, titles, review, responseCount, included } = row;
  const share = useLibraryShare(item, allowCopy && !busy);
  const hasHistory = (item.collectionBatches?.length ?? 0) > 1;
  const collecting = status === "survey.library.statusPublished";
  const pending = status === "survey.workspace.pending";
  const showDeadline = collecting || status === "survey.workspace.expired";
  const date = pending ? item.publication?.startsAt : showDeadline ? item.publication?.expiresAt : item.updatedAt;
  const dateKey = pending ? "survey.library.starts" : showDeadline ? "survey.library.ends" : "survey.library.updated";
  return (
    <ResourceCard
      layout="list"
      density="compact"
      className="h-auto rounded-none border-0 shadow-none transition-colors hover:bg-muted/30 focus-within:bg-muted/30"
      headingLevel={2}
      testId={`survey-card-${item.id}`}
      title={
        <Link className="block [overflow-wrap:anywhere] text-16 underline-offset-4 transition-colors hover:underline focus-visible:underline" href={href}>
          {item.title}
        </Link>
      }
      subtitle={question && <span className="block truncate text-12" title={question}>{question}</span>}
      badges={status && <Badge data-testid={`survey-status-${item.id}`}
        tone={collecting ? "success" : pending ? "warning" : status === "survey.library.statusReady" ? "primary" : "neutral"}
        className="text-11">{t(status)}</Badge>}
      tags={
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {date && Number.isFinite(Date.parse(date)) && (
            <time dateTime={date} className="inline-flex items-center gap-1 text-11 tabular-nums text-muted-foreground">
              <Clock3 aria-hidden className="size-3" />
              {t(dateKey, { date: new Date(date).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" }) })}
            </time>
          )}
          {item.anonymity && <span className="text-11 text-muted-foreground">
            {t(item.anonymity === "anonymous" ? "survey.public.anonymous" : "survey.public.identified")}
          </span>}
          {review > 0 && <Badge tone="warning" className="text-11">{t("survey.library.pendingCount", { count: review })}</Badge>}
          <ResourceCardTags tags={item.tags ?? []} max={3} />
          {share.notice}
        </div>
      }
      actions={
        <div className="flex w-full min-w-0 flex-col gap-2 sm:w-64 xl:w-auto xl:flex-row xl:items-center xl:gap-6">
          <p className="sr-only">
            {hasHistory && t("survey.library.currentBatch")} {t("survey.library.summary", { questions: titles.length, responses: responseCount, included })}
          </p>
          <div aria-hidden className="grid grid-cols-3 divide-x divide-border text-center tabular-nums xl:w-64">
            {([
              ["survey.library.questions", titles.length],
              [hasHistory ? "survey.library.currentBatch" : "survey.library.responseCount", responseCount],
              ["survey.library.included", included],
            ] as const).map(([key, value]) => (
              <div key={key}>
                <div className={value ? "text-16 font-semibold" : "text-16 text-muted-foreground"}>{value}</div>
                <div className="text-11 text-muted-foreground">{t(key)}</div>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-1 sm:w-64">
            <Button variant={item.publication ? "ghost" : "outline"} size="sm" className="px-2"
              aria-label={t(item.publication ? "survey.library.viewDesign" : "survey.library.continueDesigning")}
              onClick={onOpen}>{t(item.publication ? "survey.library.viewDesign" : "survey.library.design")}</Button>
            <Button variant="ghost" size="sm" className="px-2" aria-label={t("survey.workspace.publishStep")}
              onClick={onPublish}>{t("survey.library.publish")}</Button>
            <Button variant={item.publication ? "outline" : "ghost"} size="sm" className="px-2" aria-label={t("survey.library.responses")}
              onClick={onResponses}>{t("survey.library.openResponses")}</Button>
            <Menu>
              <MenuTrigger asChild>
                <Button ref={share.trigger} variant="ghost" size="icon" aria-label={t("survey.library.more", { name: item.title })}>
                  <MoreHorizontal aria-hidden className="size-4" />
                </Button>
              </MenuTrigger>
              <MenuContent align="end" sideOffset={4} className="min-w-40">
                {share.action}
                {item.publication && <MenuItem onSelect={onReport}>{t("survey.workspace.reportStep")}</MenuItem>}
                <MenuItem disabled={busy} onSelect={onRemove} className="text-destructive data-[highlighted]:text-destructive">{t("survey.library.delete")}</MenuItem>
              </MenuContent>
            </Menu>
          </div>
        </div>
      }
    />
  );
}

/** Preserves projectId when opened from a project; survey data and mutations use the live API. */
export function LiveSurveyLibrary({ projectId = null, initialCreateOpen = false }: { projectId?: string | null; initialCreateOpen?: boolean }) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const sessionContext = useOptionalSession();
  const isGuest = isGuestWorkspaceSession(sessionContext?.session?.sessionToken);
  const [items, setItems] = React.useState<SurveyRuntime[]>([]);
  const [busy, setBusy] = React.useState(true);
  const [guestFallback, setGuestFallback] = React.useState(false);
  const [skipped, setSkipped] = React.useState(0);
  const [refreshing, setRefreshing] = React.useState(false);
  const [stale, setStale] = React.useState(false);
  const [unlinked, setUnlinked] = React.useState<SurveyRuntime | null>(null);
  const [linking, setLinking] = React.useState(false);
  const detached = React.useRef(new Set<string>());
  const [guestTitle, setGuestTitle] = React.useState("");
  const [error, setError] = React.useState<SurveyDisplayMessage | null>(null);
  const [deleteError, setDeleteError] = React.useState<{ title: string; reason: SurveyDisplayMessage } | null>(null);
  const [deleting, setDeleting] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [scope, setScope] = React.useState<LibrarySearchScope>("all");
  const [responseFilter, setResponseFilter] = React.useState<LibraryResponseFilter>("all");
  const [selectedTags, setSelectedTags] = React.useState<readonly string[]>([]);
  const [untagged, setUntagged] = React.useState(false);
  const [tagMatch, setTagMatch] = React.useState<TagMatchMode>("any");
  const [statusFilter, setStatusFilter] = React.useState<MessageKey | null>(null);
  const [privacy, setPrivacy] = React.useState("");
  const [reviewOnly, setReviewOnly] = React.useState(false);
  const [sort, setSort] = React.useState("updated");
  const [creating, setCreating] = React.useState(initialCreateOpen);
  React.useEffect(() => {
    if (!initialCreateOpen) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get("create") !== "1") return;
    setCreating(true);
    url.searchParams.delete("create");
    window.history.replaceState(window.history.state, "", url);
  }, [initialCreateOpen]);
  const createControl = React.useRef<HTMLButtonElement>(null);
  const searchControl = React.useRef<HTMLInputElement>(null);
  const searchHint = React.useId();
  const cards = React.useRef<HTMLDivElement>(null);
  const [limit, setLimit] = React.useState(PAGE_SIZE);
  const nextCard = React.useRef<number | null>(null);
  const loading = React.useRef(false);
  const tagMap = React.useMemo(() => aggregateTags(items), [items]);
  const rows = React.useMemo(() => items.map(summarizeSurvey), [items]);
  const now = useCollectionClock(items.flatMap(item => item.publication ? [item.publication] : []));
  const filtering = Boolean(query.trim() || selectedTags.length || untagged || statusFilter || privacy || reviewOnly || responseFilter !== "all");
  const clearSearch = () => {
    setQuery("");
    searchControl.current?.focus();
  };
  const chooseTags = (tags: readonly string[]) => {
    setUntagged(false);
    setSelectedTags(tags);
    if (tags.length < 2) setTagMatch("any");
  };
  const clearFilters = () => {
    clearSearch();
    setScope("all");
    setResponseFilter("all");
    chooseTags([]);
    setStatusFilter(null);
    setPrivacy("");
    setReviewOnly(false);
  };
  const { matches, visibleItems } = filterLibrary(rows, {
    query, scope, responseFilter, tags: selectedTags, untagged, tagMatch, privacy, reviewOnly, statusFilter, sort, locale, now,
  });
  const totals = visibleItems.reduce((sum, { row }) => {
    sum.total += row.responseCount;
    sum.included += row.included;
    return sum;
  }, { total: 0, included: 0 });
  React.useEffect(() => {
    setLimit(PAGE_SIZE);
  }, [query, scope, responseFilter, selectedTags, untagged, tagMatch, privacy, reviewOnly, statusFilter, sort]);
  React.useEffect(() => {
    if (nextCard.current === null) return;
    cards.current?.children[nextCard.current]?.querySelector<HTMLAnchorElement>("a")?.focus();
    nextCard.current = null;
  }, [limit]);

  React.useEffect(() => {
    if (busy || error || !selectedTags.length) return;
    const vocabulary = Array.from(tagMap.keys());
    const kept = selectedTags.flatMap(tag => vocabulary.find(label => sameTag(label, tag)) ?? []);
    if (kept.length !== selectedTags.length || kept.some((tag, i) => selectedTags[i] !== tag)) {
      setSelectedTags(kept);
      if (kept.length < 2) setTagMatch("any");
    }
  }, [tagMap, selectedTags, busy, error]);

  const loadRows = React.useCallback((entries: unknown[] | null | undefined, local: boolean, updating = false) => {
    const result = entries && readLibraryRows(entries);
    if (!result || (!result.items.length && result.skipped)) {
      if (updating) setStale(true);
      else setError({ key: "survey.library.invalidData" });
      return;
    }
    setItems(result.items);
    setSkipped(result.skipped);
    setGuestFallback(local);
    setStale(false);
    setError(null);
    setDeleteError(null);
  }, []);

  const refresh = React.useCallback(async (mode: "load" | "retry" | "update" = "load") => {
    if (loading.current) return;
    loading.current = true;
    if (mode === "update") setRefreshing(true);
    else setBusy(true);
    try {
      const entries = unwrapSurveyCollectionPayload(await surveyRequest<unknown>("/surveys"));
      loadRows(entries, false, mode === "update");
      if (mode === "retry") searchControl.current?.focus();
    } catch (reason) {
      const cause = reason instanceof Error ? reason.cause : null;
      const http = reason instanceof ApiError ? reason : cause instanceof ApiError ? cause : null;
      const denied = (http && [401, 403].includes(http.status)) ||
        (reason instanceof Error && reason.message === surveyRuntimeMessages.login);
      if (isGuest && mode !== "update") loadRows(listGuestSurveys(), true);
      else if (mode === "update" && !denied) setStale(true);
      else {
        setItems([]);
        setUnlinked(null);
        setStale(false);
        setError(surveyErrorMessage(reason, "survey.library.loadFailed"));
      }
    } finally {
      loading.current = false;
      setRefreshing(false);
      setBusy(false);
    }
  }, [isGuest, loadRows]);

  React.useEffect(() => { void refresh(); }, [refresh]);

  const linkCreated = async (created: SurveyRuntime) => {
    if (!projectId || linking) return;
    setLinking(true);
    try {
      await linkProjectResource({ projectId, kind: "survey", resourceId: created.id });
    } catch {
      // The survey already exists. Retrying only the relationship avoids duplicate drafts.
      detached.current.add(created.id);
      setUnlinked(created);
      setItems(previous => [created, ...previous.filter(item => item.id !== created.id)]);
      return;
    } finally {
      setLinking(false);
    }
    detached.current.delete(created.id);
    setUnlinked(null);
    router.push(withProjectId(surveyPath(created.id, "design"), projectId));
  };

  const remove = async (item: SurveyRuntime) => {
    if (deleting || !window.confirm(t("survey.library.deleteConfirm", { name: item.title }))) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      if (guestFallback) {
        deleteGuestSurvey(item.id);
        loadRows(listGuestSurveys(), true);
        return;
      }
      await surveyRequest(`/surveys/${encodeURIComponent(item.id)}`, {
        method: "DELETE",
        query: { expectedVersion: String(item.version) },
      });
      await refresh();
    } catch (reason) { setDeleteError({ title: item.title, reason: surveyErrorMessage(reason, "survey.library.deleteFailed") }); }
    finally { setDeleting(false); }
  };

  const itemProject = (id: string) => detached.current.has(id) ? null : projectId;
  const destination = (item: SurveyRuntime) => {
    const pendingImport = !item.publication && hasPendingAiImport(item.id);
    return withProjectId(
      pendingImport ? `/studio/survey/${encodeURIComponent(item.id)}?step=import&mode=ai` : surveyPath(item.id, "design"),
      itemProject(item.id),
    );
  };

  return (
    <main className={`${RESOURCE_PAGE_CLASS} space-y-4`}>
      <ProjectBreadcrumb projectId={projectId} sub="survey" className="" />
      <ResourcePageHeader title={t("survey.library.title")} action={
        <Button ref={createControl} variant="primary" data-testid="survey-create-primary" disabled={linking || !!unlinked} onClick={() => setCreating(true)}>
          <Plus aria-hidden className="size-4" />{t("survey.create.title")}
        </Button>
      } />

      <div className="flex flex-col gap-4">
        <SurveyLibraryNav active="surveys" />
        {unlinked && (
          <div role="alert" className="flex flex-wrap items-center gap-3 rounded-card border border-warning/40 bg-card p-3 text-13">
            <p className="min-w-0 flex-1 basis-52 break-words">{t("survey.library.failedLink", { name: unlinked.title })}</p>
            <Button disabled={linking} variant="outline" onClick={() => router.push(surveyPath(unlinked.id, "design"))}>
              {t("survey.library.openStandalone")}
            </Button>
            <Button disabled={linking} variant="primary" onClick={() => void linkCreated(unlinked)}>
              {t("survey.library.retryLink")}
            </Button>
            <Button disabled={linking} variant="ghost" onClick={() => setUnlinked(null)}>{t("common.close")}</Button>
          </div>
        )}

        <section className="min-w-0 space-y-4" aria-label={t("survey.library.myList")} aria-busy={busy || refreshing}>
          <div className="flex flex-wrap items-center gap-2 lg:gap-3">
            <div className="flex w-full sm:min-w-72 sm:max-w-md sm:flex-1">
              <select aria-label={t("survey.library.scope")} value={scope}
                onChange={event => setScope(event.target.value as LibrarySearchScope)}
                className="h-9 rounded-l-control border border-input bg-card px-2 text-13 focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                {(["all", "title", "question", "tag", "id"] as const).map(key =>
                  <option key={key} value={key}>{t(`survey.library.scope.${key}`)}</option>)}
              </select>
              <div className="relative min-w-0 flex-1">
                <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input ref={searchControl} title={t("survey.library.searchHelp")} className="w-full rounded-l-none border-l-0 pl-9 pr-8" aria-label={t("survey.library.search")}
                  placeholder={t(scope === "all" ? "survey.library.searchHint" : scope === "id" ? "survey.library.idHint" : `survey.library.scope.${scope}`)}
                  aria-describedby={searchHint}
                  onKeyDown={event => {
                    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
                    if (event.key === "ArrowDown" && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
                      const first = cards.current?.querySelector<HTMLAnchorElement>("a");
                      if (first) {
                        event.preventDefault();
                        first.focus();
                      }
                    }
                    if (event.key === "Escape" && query) {
                      event.preventDefault();
                      clearSearch();
                    }
                    if (event.key === "Enter" && query.trim() && !busy && !error && visibleItems.length === 1) {
                      event.preventDefault();
                      router.push(destination(visibleItems[0]!.row.item));
                    }
                  }}
                  value={query} onChange={event => setQuery(event.target.value)} />
                <span className="sr-only" id={searchHint}>{t("survey.library.searchHelp")}</span>
                {query && <Button variant="ghost" size="icon" className="absolute right-0 top-0"
                  aria-label={t("survey.templates.clearSearch")} onClick={clearSearch}><X aria-hidden className="size-4" /></Button>}
              </div>
            </div>
            {!busy && !error && !guestFallback && (
              <Button variant="outline" size="icon" disabled={refreshing || deleting || linking}
                aria-label={t(refreshing ? "survey.library.refreshing" : "survey.library.refresh")}
                title={t("survey.library.refresh")} onClick={() => void refresh("update")}>
                <RefreshCw aria-hidden className={refreshing ? "size-4 motion-safe:animate-spin" : "size-4"} />
              </Button>
            )}
            {!busy && !error && items.length > 0 && <>
              <label className="relative">
                <ArrowDownWideNarrow aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <select aria-label={t("survey.library.sort")} value={sort} onChange={event => setSort(event.target.value)}
                  className="h-9 rounded-control border border-border bg-card pl-9 pr-3 text-13 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <option value="updated">{t("survey.library.recent")}</option>
                  <option value="responses">{t("survey.library.mostResponses")}</option>
                  <option value="included">{locale === "en" ? "Most valid responses" : "有效答卷最多"}</option>
                  <option value="review">{locale === "en" ? "Most pending reviews" : "待复核最多"}</option>
                  <option value="deadline">{t("survey.library.deadline")}</option>
                  <option value="name">{t("survey.library.byName")}</option>
                </select>
              </label>
              <select aria-label={t("survey.library.privacy")} value={privacy} onChange={event => setPrivacy(event.target.value)}
                className="h-9 rounded-control border border-border bg-card px-2 text-13 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <option value="">{t("survey.library.allPrivacy")}</option>
                <option value="anonymous">{t("survey.public.anonymous")}</option>
                <option value="identified">{t("survey.public.identified")}</option>
              </select>
              <select aria-label={t("survey.library.responseFilter")} value={responseFilter}
                onChange={event => setResponseFilter(event.target.value as LibraryResponseFilter)}
                className="h-9 rounded-control border border-border bg-card px-2 text-13 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <option value="all">{t("survey.library.allResponses")}</option>
                <option value="with">{t("survey.library.withResponses")}</option>
                <option value="none">{t("survey.library.noResponses")}</option>
              </select>
              <label className="inline-flex min-h-9 cursor-pointer items-center gap-2 px-1 text-13">
                <input type="checkbox" className="size-4 accent-primary" checked={reviewOnly} onChange={event => setReviewOnly(event.target.checked)} />
                {t("survey.library.needsReview")}
              </label>
              {(filtering || scope !== "all") && visibleItems.length > 0 && <Button variant="ghost" size="sm" onClick={clearFilters}>{t("survey.library.clearFilters")}</Button>}
            </>}
          </div>
          {!busy && !error && items.length > 0 && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <div role="group" aria-label={t("survey.library.filterStatus")} className="flex flex-wrap items-center gap-1">
                  {[null, ...STATUS_ORDER].map(status => {
                    const count = status ? matches.filter(row => row.status === status).length : matches.length;
                    const selected = statusFilter === status;
                    if (status && !count && !selected) return null;
                    return (
                      <Button key={status ?? "all"} size="sm" variant={selected ? "secondary" : "ghost"}
                        className={selected ? "bg-accent font-semibold text-accent-foreground" : undefined} aria-pressed={selected} onClick={() => setStatusFilter(status)}>
                        {t(status ?? "survey.library.all")}
                        <span className="min-w-5 rounded-full bg-card px-1 text-11 tabular-nums text-muted-foreground">{count}</span>
                      </Button>
                    );
                  })}
                </div>
                <div role="status" aria-label={t("survey.library.countLabel")} className="ml-auto flex flex-wrap gap-x-3 gap-y-1 text-12 tabular-nums text-muted-foreground">
                  <span>{filtering ? t("survey.library.matchedCount", { matched: visibleItems.length, total: items.length }) : t("survey.library.count", { count: items.length })}</span>
                  {visibleItems.length > 0 && <span>{t("survey.library.totals", totals)}</span>}
                </div>
              </div>
              <TagFilterBar tags={[...tagMap.entries()].map(([tag, count]) => ({ tag, count }))}
                selected={selectedTags} onChange={chooseTags} match={tagMatch}
                allActive={!untagged && selectedTags.length === 0}
                extras={untagged || (tagMap.size > 0 && items.some(item => !item.tags?.length)) || selectedTags.length > 1 ? <>
                  {(untagged || items.some(item => !item.tags?.length)) && <Button size="sm"
                    aria-pressed={untagged} variant={untagged ? "primary" : "outline"}
                    onClick={() => { chooseTags([]); setUntagged(!untagged); }}>
                    {locale === "en" ? "Untagged" : "无标签"}
                  </Button>}
                  {selectedTags.length > 1 && <label className="inline-flex items-center gap-2 text-12">
                    <input type="checkbox" checked={tagMatch === "all"}
                      onChange={event => setTagMatch(event.target.checked ? "all" : "any")} />
                    {locale === "en" ? "Require all tags" : "同时包含所选标签"}
                  </label>}
                </> : undefined}
                prefix="survey" business={t("survey.library.business")} maxVisible={7} />
            </div>
          )}

          {!busy && !error && stale && <p role="alert" className="rounded-control bg-warning-tint p-3 text-13 text-warning-tint-foreground">{t("survey.library.stale")}</p>}
          {!busy && !error && skipped > 0 && <p role="alert" className="text-13 text-destructive">{t("survey.library.skipped", { count: skipped })}</p>}
          {error && <div role="alert" data-testid="err-survey-library" className="flex flex-col items-start gap-3 rounded-lg border border-destructive bg-card p-4 text-13 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 break-words"><p className="font-medium">{t("survey.library.loadFailed")}</p><p className="mt-1 text-muted-foreground">{displaySurveyMessage(error, t, locale)}</p></div>
            <Button variant="outline" className="shrink-0" disabled={busy} onClick={() => void refresh("retry")}>{t(busy ? "survey.library.reloading" : "survey.library.reload")}</Button>
          </div>}
          {deleteError && <div role="alert" className="space-y-2 rounded-lg border border-destructive bg-card p-4 text-13">
            <p className="break-words font-medium">{t("survey.library.deleteFailedFor", { name: deleteError.title })}</p>
            <p className="text-muted-foreground">{displaySurveyMessage(deleteError.reason, t, locale)}</p>
            <Button variant="outline" disabled={busy || deleting} onClick={() => void refresh("retry")}>{t("survey.library.reload")}</Button>
          </div>}
          {busy && <LibraryLoading />}
          {!busy && !error && visibleItems.length > 0 && (
            <div ref={cards} className="divide-y divide-border overflow-hidden rounded-card border border-border">
              {visibleItems.slice(0, limit).map(({ row, status, question }) => (
                <SurveyRow
                  key={row.item.id}
                  row={row}
                  status={status}
                  question={question}
                  allowCopy={!isGuest && !stale}
                  busy={stale || deleting || refreshing || linking || row.item.id === unlinked?.id}
                  href={destination(row.item)}
                  onOpen={() => router.push(destination(row.item))}
                  onRemove={() => void remove(row.item)}
                  onPublish={() => router.push(withProjectId(surveyPath(row.item.id, "publish"), itemProject(row.item.id)))}
                  onResponses={() => router.push(withProjectId(surveyPath(row.item.id, "responses"), itemProject(row.item.id)))}
                  onReport={() => router.push(withProjectId(surveyPath(row.item.id, "report"), itemProject(row.item.id)))}
                />
              ))}
            </div>
          )}
          {!busy && !error && limit < visibleItems.length && (
            <Button variant="outline" className="w-full" onClick={() => {
              nextCard.current = limit;
              setLimit(limit + PAGE_SIZE);
            }}>
              {locale === "en" ? "Show more" : "加载更多"} · {limit} / {visibleItems.length}
            </Button>
          )}

          {!busy && !error && visibleItems.length > 5 && (
            <Button variant="ghost" size="sm" className="float-right" onClick={() => searchControl.current?.focus()}>
              {t("survey.library.backToSearch")}
            </Button>
          )}
          {!busy && !error && items.length > 0 && !filtering && (
            <Link href="/studio/survey?tab=reports" className="inline-flex min-h-7 items-center text-12 text-muted-foreground underline-offset-4 transition-colors hover:underline">
              {t("survey.library.createReport")}
            </Link>
          )}

          {!busy && !error && items.length > 0 && visibleItems.length === 0 && (
            <div className="space-y-3 rounded-card border border-dashed border-border bg-card px-4 py-12 text-center">
              <Search aria-hidden className="mx-auto size-6 text-muted-foreground" />
              <p role="status" className="text-14 font-medium">{t("survey.library.noMatches")}</p>
              <p className="mx-auto max-w-md text-12 text-muted-foreground">{t("survey.library.searchHelp")}</p>
              <Button variant="outline" size="sm" onClick={clearFilters}>{t("survey.library.clearFilters")}</Button>
            </div>
          )}
          {!busy && !error && items.length === 0 && (
            <div data-testid="empty" className="space-y-3 rounded-card border border-dashed border-border px-5 py-12 text-center">
              <FileText aria-hidden className="mx-auto size-8 text-muted-foreground" />
              <h2 className="text-18 font-semibold">{t("survey.library.emptyTitle")}</h2>
              <p className="text-14 text-muted-foreground">{t(guestFallback ? "survey.library.guestEmptyHint" : "survey.library.emptyHint")}</p>
              {!guestFallback && <Button asChild variant="outline">
                <Link href="/studio/survey?tab=modules">{t("survey.library.browseTemplates")}</Link>
              </Button>}
            </div>
          )}
        </section>
      </div>

      {guestFallback ? (
        <Dialog
          open={creating}
          onOpenChange={(next) => {
            setCreating(next);
            if (!next) setGuestTitle("");
          }}
        >
          <DialogContent data-testid="survey-guest-create-dialog">
            <DialogTitle>{t("survey.create.title")}</DialogTitle>
            <DialogDescription className="sr-only">{t("survey.create.description")}</DialogDescription>
            <form
              className="space-y-4"
              onSubmit={(event) => {
                event.preventDefault();
                const trimmed = guestTitle.trim();
                if (!trimmed) return;
                createGuestSurvey({ title: trimmed });
                setGuestTitle("");
                setCreating(false);
                loadRows(listGuestSurveys(), true);
              }}
            >
              <label className="block space-y-2 text-13">
                <span>{t("survey.create.name")}</span>
                <Input
                  autoFocus
                  data-testid="survey-guest-create-name"
                  aria-label={t("survey.create.name")}
                  value={guestTitle}
                  onChange={(event) => setGuestTitle(event.target.value)}
                />
              </label>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setCreating(false)}>
                  {t("common.cancel")}
                </Button>
                <Button type="submit" variant="primary" data-testid="survey-guest-create-submit" disabled={!guestTitle.trim()}>
                  {t("survey.create.next")}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      ) : (
        <CreateSurveyDialog onProjectCreated={projectId ? linkCreated : undefined} onReturnFocus={()=>{const control=createControl.current;if(control?.isConnected&&!control.disabled&&control.getAttribute("aria-disabled")!=="true")control.focus();}} knownTags={tagMap} open={creating} onOpenChange={setCreating} onCreated={async (id, mode, draft) => {
          if (mode === "ai" && draft) {
            router.push(withProjectId(`/studio/survey/new/import?draft=${encodeURIComponent(encodeSurveyCreationDraft(draft))}`, projectId));
            return;
          }
          if (!id) return;
          router.push(withProjectId(surveyPath(id, "design"), projectId));
        }} />
      )}
    </main>
  );
}
