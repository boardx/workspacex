"use client";
import { RESOURCE_GRID_CLASS, RESOURCE_PAGE_CLASS, ResourcePageHeader } from "@/components/ui/resource-card";
import { interviewCategoryText } from "@/lib/interview-category-text";
import { useI18n } from "@/lib/i18n/provider";
import { interviewStatusLabel } from "@/lib/interview-status-copy";

import * as React from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, CalendarDays, Plus, Users, Workflow, Grid2x2Check } from "lucide-react";
import { WorkflowActionButton as ActionButton } from "@/components/research-studio/research-workflow-actions";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";

import { JourneyTools, type Destination } from "./studio/journey-map";
import {ExpertLibrary} from "./studio/simulation";
import {InterviewCard} from "./studio/history-card";
import {listStudios,studioScope,type StudioCard} from "./studio/studio-store";
import "./studio/studio.css";
import { ExpertAvatarEditor } from "./expert-avatar";
import { ResourceCard } from "@/components/ui/resource-card";
import { StudioHistoryFilters, StudioHistoryCard, type HistorySort } from "@/components/studio/studio-history";
import { Badge } from "@/components/ui/badge";
import { ApiError } from "@/lib/api-client";
import { aggregateTags, hasTag, matchesQuery, matchesTags } from "@/lib/tag-utils";
import {
  loadDigitalExperts,
  loadDigitalInterviewHistory,
  type DigitalExpertCatalogRow,
  type DigitalInterviewHistoryRow,
} from "@/lib/interview-api";
import { cn } from "@/lib/utils";
import { DigitalInterviewCreateModal } from "./digital-interview-create-modal";
import { ProjectBreadcrumb, withProjectId } from "@/components/project/project-breadcrumb";
import { listMockDigitalInterviewDrafts, type MockDigitalInterviewDraft } from "@/lib/mock/digital-interview-drafts";
import { InterviewHistoryCardActions } from "./interview-history-card-actions";
import {
  MOCK_DIGITAL_EXPERTS,
} from "@/lib/mock/digital-expert-personas";
import { useOptionalSession } from "@/components/session/session-provider";
import { isGuestWorkspaceSession, listGuestInterviews } from "@/lib/guest-workspace-store";

type Tab = "history" | "experts";
type LoadState<T> =
  | { kind: "loading" }
  | { kind: "ready"; items: readonly T[] }
  | { kind: "error"; reason: string };



function reasonOf(error: unknown): string {
  if (error instanceof ApiError) return error.reasonCode ?? error.message;
  return error instanceof Error ? error.message : "DEPENDENCY_UNAVAILABLE";
}

export function InterviewStudioHome(props: React.ComponentProps<typeof Home>) {
  const scope = studioScope(useOptionalSession()?.session);
  return <Home key={JSON.stringify([scope, props.projectId])} {...props} />;
}

function Home({
  fromInterview,
  initialTab = "history",
  initialCreateOpen = false,
  includeMockPreviews = false,
  projectId = null,
}: {
  fromInterview?:string;
  initialTab?: Tab;
  initialCreateOpen?: boolean;
  includeMockPreviews?: boolean;
  /** 项目中枢 B2-S2：从项目「研究洞察 › 用户洞察」带 `?projectId=` 进来，新建访谈直接带项目 scope。 */
  projectId?: string | null;
}) {
  const { t, locale } = useI18n();
  const sessionContext = useOptionalSession();
  const scopeKey = studioScope(sessionContext?.session);
  const isGuest = scopeKey === "guest" && isGuestWorkspaceSession(sessionContext?.session?.sessionToken);
  const [invited,setInvited] = React.useState<string>();
  const [preferredMode, prefer] = React.useState<"real" | "sim">();
  const createInterview = (mode?: "real" | "sim") => {
    setInvited(undefined);
    prefer(mode);
    setCreateOpen(true);
  };
  const [tools, setTools] = React.useState<"map" | "cross">();
  const [loadedFor, setLoadedFor] = React.useState<readonly DigitalInterviewHistoryRow[]>();
  React.useEffect(() => {
    const read = () => {
      const { hash } = window.location;
      setTools(hash === "#map" ? "map" : hash === "#cross" ? "cross" : undefined);
    };
    read();
    window.addEventListener("hashchange", read);
    window.addEventListener("popstate", read);
    return () => {
      window.removeEventListener("hashchange", read);
      window.removeEventListener("popstate", read);
    };
  }, []);
  const host = React.useRef<HTMLElement>(null);
  React.useEffect(() => { host.current?.scrollTo?.(0, 0); }, [tools]);
  const [studios,setStudios] = React.useState<Map<string,StudioCard>>(new Map());
  const [studioError,setStudioError] = React.useState(false);
  const [phase, setPhase] = React.useState("");
  const [mode,setMode] = React.useState<""|"sim"|"real">("");
  const [query, setQuery] = React.useState("");
  const [sort, setSort] = React.useState<HistorySort>("recent");
  const [notice, setNotice] = React.useState(false);
  const [revision, setRevision] = React.useState(0);

  const [expertRevision, setExpertRevision] = React.useState(0);
  const [tab, setTab] = React.useState<Tab>(initialTab);
  function changeTab(value: string) {
    if (value !== "history" && value !== "experts") return;
    const url = new URL(window.location.href);
    url.searchParams.set("tab", value);
    url.hash = "";
    setTools(undefined);
    window.history.replaceState(window.history.state, "", url);
    setTab(value);
  }
  function navigate(to: Destination) {
    if (to === "history" || to === "experts") return changeTab(to);
    const url = new URL(window.location.href);
    url.hash = to;
    window.history.pushState(null, "", url);
    setTools(to);
  }
  const [selectedTags, setSelectedTags] = React.useState<readonly string[]>([]);
  const [domain, setDomain] = React.useState<string | undefined>();
  const [history, setHistory] = React.useState<LoadState<DigitalInterviewHistoryRow>>({ kind: "loading" });
  const [experts, setExperts] = React.useState<LoadState<DigitalExpertCatalogRow>>({ kind: "loading" });
  const [createOpen, setCreateOpen] = React.useState(initialCreateOpen);

  React.useEffect(() => {
    let active = true;
    setHistory({ kind: "loading" });
    void loadDigitalInterviewHistory().then(
      (result) => active && setHistory({
        kind: "ready",
        items: combineHistoryRows(result.items, includeMockPreviews),
      }),
      (error: unknown) => {
        if (!active) return;
        if (isGuest) {
          setHistory({
            kind: "ready",
            items: combineHistoryRows(listGuestInterviews(), includeMockPreviews),
          });
          return;
        }
        setHistory({ kind: "error", reason: reasonOf(error) });
      },
    );
    return () => { active = false; };
  }, [includeMockPreviews, isGuest, revision, scopeKey]);

  React.useEffect(() => {
    if (tab !== "experts") return;
    if (includeMockPreviews) {
      setExperts({ kind: "ready", items: MOCK_DIGITAL_EXPERTS });
      return;
    }

    let active = true;
    setExperts({ kind: "loading" });
    void loadDigitalExperts().then(
      (result) => active && setExperts({ kind: "ready", items: result.items }),
      (error: unknown) => {
        if (!active) return;
        if (isGuest) {
          setExperts({ kind: "ready", items: MOCK_DIGITAL_EXPERTS });
          return;
        }
        setExperts({ kind: "error", reason: reasonOf(error) });
      },
    );
    return () => { active = false; };
  }, [includeMockPreviews, isGuest, tab, expertRevision, scopeKey]);

  const refreshHistory = React.useCallback(() => { setNotice(true); setRevision(value => value + 1); }, []);

  const historyItems = React.useMemo(
    () => history.kind === "ready" ? history.items : [],
    [history],
  );
  React.useEffect(() => {
    let active = true;
    setStudioError(false);
    setStudios(new Map());
    const ids = historyItems.filter(i => i.kind === "batch").map(i => i.interviewId);
    if (!ids.length) {
      setLoadedFor(historyItems);
      return;
    }
    void listStudios(scopeKey, ids).then(
      cards => { if (active) setStudios(cards); },
      () => { if (active) setStudioError(true); },
    ).finally(() => { if (active) setLoadedFor(historyItems); });
    return () => { active = false; };
  }, [historyItems, scopeKey]);
  const sessions = React.useMemo(() => historyItems.flatMap(item => {
    const card = studios.get(item.interviewId);
    return card && item.kind === "batch" && !item.interviewId.startsWith("mock-batch-")
      ? [{ id: item.interviewId, name: item.name, version: card.version, data: { ...card.data, tags: [...item.tags] } }]
      : [];
  }), [studios, historyItems]);
  // Metadata edits change the history name without rewriting saved studio snapshots.
  const knownNames = React.useMemo(() => historyItems.map(item => item.name), [historyItems]);
  const knownTags = React.useMemo(() => aggregateTags(historyItems), [historyItems]);
  const availableTags = React.useMemo(() => Array.from(knownTags.keys()), [knownTags]);
  const modeOf=(item:DigitalInterviewHistoryRow)=>studios.get(item.interviewId)?.data.mode??"sim";
  const terms = query.normalize("NFKC").trim().split(/\s+/u);
  const filtered = Boolean(mode || phase || query.trim() || selectedTags.length);
  const clearFilters = () => { setMode(""); setPhase(""); setQuery(""); setSelectedTags([]); };
  const visibleHistoryItems = historyItems.filter(item => {
    const data=studios.get(item.interviewId)?.data;
    const ready = data ? data.summary.reportReady === true : item.status === "completed";
    const fields = [item.name, item.topic, data?.brief, data?.summary.roster, ...item.tags].map(field=>field?.normalize("NFKC"));
    return (!mode || modeOf(item) === mode) && (!phase || (phase === "report") === ready)
      && matchesTags(item.tags, selectedTags) && terms.every(term => matchesQuery(term, fields));
  })
    .sort((a, b) => (Date.parse(b.updatedAt) - Date.parse(a.updatedAt)) * (sort === "recent" ? 1 : -1));
  const expertItems = React.useMemo(
    () => experts.kind === "ready" ? experts.items : [],
    [experts],
  );
  const expertDomains = React.useMemo(
    () => Array.from(new Set([...expertItems.flatMap((expert) => expert.domains)])),
    [expertItems],
  );
  const visibleExperts = domain === undefined
    ? expertItems
    : expertItems.filter((expert) => expert.domains.includes(domain));

  React.useEffect(() => {
    if (history.kind === "ready" && selectedTags.some(t => !hasTag(availableTags, t))) setSelectedTags(selectedTags.filter(t => hasTag(availableTags, t)));
  }, [availableTags, history.kind, selectedTags]);

  return (
    <main ref={host} className="min-w-0 flex-1 overflow-y-auto bg-background">
      <div data-testid="itv-home-page" className={RESOURCE_PAGE_CLASS}>
        <ProjectBreadcrumb projectId={projectId} sub="itv" className="mb-3" />
        {tools ? (
          <JourneyTools key={tools} scopeKey={scopeKey} projectId={projectId} sessions={sessions}
            cross={tools === "cross"} pending={history.kind === "loading" || loadedFor !== historyItems}
            error={history.kind === "error" || studioError} retry={() => setRevision(n => n + 1)}
            navigate={navigate} create={createInterview} />
        ) : <>
        <ResourcePageHeader
          title={t("itv.title")}
          meta={history.kind === "ready" ? t("itv.history.count", { count: history.items.length }) : undefined}
          action={<div className="flex flex-wrap items-center gap-2">
            <ActionButton type="button" data-testid="itv-open-map" onClick={()=>navigate("map")} aria-label="访谈流程总览">
              <Workflow aria-hidden className="size-4"/><span className="hidden sm:inline">流程总览</span>
            </ActionButton>
            <ActionButton type="button" data-testid="itv-open-cross" onClick={()=>navigate("cross")}>
              <Grid2x2Check aria-hidden className="size-4"/>跨场分析
            </ActionButton>
            <ActionButton type="button" variant="primary" data-testid="itv-create" onClick={()=>createInterview()}>
            <Plus className="size-4" aria-hidden />{t("itv.new")}
          </ActionButton></div>}
        />

        <Tabs value={tab} onValueChange={changeTab}>
        <TabsList aria-label={t("itv.tabs")} className="mt-4 flex gap-4">
          <TabsTrigger value="history" data-testid="itv-tab-history">
            {t("itv.history")}
          </TabsTrigger>
          <TabsTrigger value="experts" data-testid="itv-tab-experts">
            {t("itv.experts")}
          </TabsTrigger>
        </TabsList>

        {tab === "history" ? (
          <TabsContent value="history" aria-label={t("itv.history")} className="pt-4">
            <div className="itv-studio mb-3 flex flex-wrap items-center gap-3">
              <div className="tabs h-mode w-fit" role="group" aria-label="访谈方式">
              {(["","sim","real"] as const).map((v,i)=><button type="button" data-testid={"filter-"+(v||"all")} key={v} className={"btn "+(mode===v?"on":"")} aria-pressed={mode===v} onClick={()=>setMode(v)}>{["全部","模拟访谈","真人访谈"][i]} {historyItems.filter(item=>!v||modeOf(item)===v).length}</button>)}
              </div>
              <select className="v8select" aria-label="访谈进度" value={phase} onChange={event=>setPhase(event.target.value)}>
                <option value="">全部进度</option>
                <option value="open">未生成报告</option>
                <option value="report">已生成报告</option>
              </select>
              {filtered && history.kind === "ready" && <small className="muted" role="status">匹配 {visibleHistoryItems.length} / {historyItems.length} 场</small>}
              {filtered && visibleHistoryItems.length > 0 && <button type="button" className="btn text" onClick={clearFilters}>{t("itv.clearFilters")}</button>}
            </div>
            {studioError&&<p className="mb-2 text-sm text-muted-foreground" role="status">暂时无法读取访谈进度。<button className="underline" onClick={()=>setRevision(n=>n+1)}>重试</button></p>}
            <div onKeyDown={event=>{
              if (event.key==="Escape" && !event.nativeEvent.isComposing && event.target instanceof HTMLInputElement && query) { event.preventDefault(); setQuery(""); }
            }}>
            <StudioHistoryFilters business={t("itv.history.business")} prefix="itv-history" tags={availableTags} selectedTags={selectedTags} onTagsChange={setSelectedTags} query={query} onQueryChange={setQuery} sort={sort} onSortChange={setSort} />
            </div>
            {notice && <p role="status" data-testid="itv-history-saved" className="mt-4 text-12 text-success">{t("itv.saved")}</p>}
            <div className="mt-4"><HistoryContent studios={studios} filter={tag=>setSelectedTags([tag])} projectId={projectId} state={history.kind === "ready" ? { kind: "ready", items: visibleHistoryItems } : history} onChanged={refreshHistory} filtered={filtered} onClearFilters={clearFilters} onRetry={() => setRevision(value => value + 1)} /></div>
          </TabsContent>
        ) : (
          <TabsContent value="experts" aria-label={t("itv.experts")} className="pt-4">
            {fromInterview && historyItems.some(i=>i.interviewId===fromInterview) && <Link className="mb-4 inline-flex items-center gap-2 text-sm font-medium" data-testid="back-picker" href={withProjectId("/itv/"+encodeURIComponent(fromInterview)+"/setup",projectId)}><ArrowLeft className="size-4"/>返回本次访谈</Link>}
            {!includeMockPreviews&&<div className="itv-studio mb-6"><div className="v2 hub inset-hub experts"><ExpertLibrary scopeKey={scopeKey} start={id=>{setInvited(id);prefer("sim");setCreateOpen(true)}}/></div></div>}
            <h2 className="mb-3 mt-6 text-base font-semibold">快捷访谈</h2>
            <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
              <FilterBar>
                {[undefined, ...expertDomains].map((value) => (
                  <FilterButton key={value ?? "all"} active={domain === value} onClick={() => setDomain(value)}>
                    {value === undefined ? t("itv.experts.all") : interviewCategoryText(value, locale)}
                  </FilterButton>
                ))}
              </FilterBar>
              <p data-testid="itv-expert-count" className="py-2 text-xs text-muted-foreground">
                {t("itv.experts.count", { count: visibleExperts.length })}
              </p>
            </div>

            <ExpertContent projectId={projectId}
              state={experts.kind === "ready" ? { kind: "ready", items: visibleExperts } : experts}
              preview={includeMockPreviews}
              filtered={Boolean(domain)}
              onRetry={() => setExpertRevision(value => value + 1)}
              onClearFilters={() => setDomain(undefined)}
            />
          </TabsContent>
        )}
        </Tabs>
        </>}
      </div>
      <DigitalInterviewCreateModal preferredMode={preferredMode} expertId={invited} open={createOpen} onOpenChange={open => {
        setCreateOpen(open);
        const url = new URL(window.location.href);
        if (!open && url.searchParams.has("create")) {
          url.searchParams.delete("create");
          window.history.replaceState(window.history.state, "", url);
        }
      }} projectId={projectId} knownTags={knownTags} knownNames={knownNames} />
    </main>
  );
}

function mockDraftHistoryRow(draft: MockDigitalInterviewDraft): DigitalInterviewHistoryRow {
  const actionByStep = {
    1: "confirm_topic",
    2: "confirm_experts",
    3: "confirm_questions",
    4: "continue_runs",
    5: "view_report",
  } as const;
  const statusByStep = {
    1: "draft",
    2: "experts_pending",
    3: "questions_pending",
    4: "running",
    5: "completed",
  } as const;
  return {
    interviewId: draft.interviewId,
    kind: "batch",
    name: draft.name,
    tags: [...draft.tags],
    topic: draft.topic,
    status: statusByStep[draft.currentStep],
    expertCount: draft.selectedExpertIds.length,
    completedExpertCount: draft.currentStep === 5 ? draft.selectedExpertIds.length : 0,
    primaryAction: actionByStep[draft.currentStep],
    updatedAt: draft.updatedAt ?? new Date(0).toISOString(),
  };
}

function combineHistoryRows(serverItems: readonly DigitalInterviewHistoryRow[], includeMockPreviews: boolean): readonly DigitalInterviewHistoryRow[] {
  return [
    ...(includeMockPreviews ? listMockDigitalInterviewDrafts().map(mockDraftHistoryRow) : []),
    ...serverItems.filter((item) => !item.interviewId.startsWith("mock-batch-")),
  ];
}

function FilterBar({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-wrap items-center gap-2">{children}</div>;
}

function FilterButton({ active, onClick, children }: {
  active: boolean; onClick: () => void; children: React.ReactNode;
}) {
  return (
    <button type="button" aria-pressed={active} onClick={onClick} className={cn(
      "h-7 rounded-md border px-2.5 text-12 font-medium transition-colors",
      active ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background text-muted-foreground hover:text-background-foreground",
    )}>{children}</button>
  );
}

function HistoryContent({ studios,filter,state, onChanged, filtered, onClearFilters, onRetry, projectId }: { studios:Map<string,StudioCard>;filter:(tag:string)=>void;projectId: string | null; state: LoadState<DigitalInterviewHistoryRow>; onChanged: () => void; filtered: boolean; onClearFilters: () => void; onRetry: () => void }) {
  const { t } = useI18n();
  if (state.kind === "loading") return <StatePanel>{t("itv.history.loading")}</StatePanel>;
  if (state.kind === "error") return <StatePanel testId="itv-history-error"><p>{t("itv.history.error")}</p><ActionButton variant="outline" className="mt-4" onClick={onRetry}>{t("itv.history.retry")}</ActionButton></StatePanel>;
  if (state.items.length === 0) return (
    <StatePanel testId="itv-history-empty">
      <p>{filtered ? t("itv.history.filterEmpty") : t("itv.history.empty")}</p>
      {filtered && <ActionButton variant="outline" className="mt-4" onClick={onClearFilters}>{t("itv.clearFilters")}</ActionButton>}
    </StatePanel>
  );
  return (
    <div className={RESOURCE_GRID_CLASS}>
      {state.items.map(item=>{
        const card=studios.get(item.interviewId);
        return card?<InterviewCard key={item.interviewId} filter={filter} card={card} item={item} onChanged={onChanged} projectId={projectId}/>:<HistoryCard projectId={projectId} key={item.interviewId} item={item} onChanged={onChanged} />;
      })}
    </div>
  );
}

function HistoryCard({ item, onChanged, projectId }: { projectId: string | null; item: DigitalInterviewHistoryRow; onChanged: () => void }) {
  const { t, locale } = useI18n();
  const action = historyPrimaryAction(item, t);
  const completion = item.expertCount > 0 ? Math.min(100, Math.round(item.completedExpertCount / item.expertCount * 100)) : null;
  return <StudioHistoryCard testId={`itv-history-card-${item.interviewId}`} title={item.name}
    status={<Badge tone="neutral">{interviewStatusLabel(item.status, locale)}</Badge>} description={item.topic || t("studioSuite.itv.home.unconfirmedTopic")} tags={item.tags}
    metadata={<><span className="inline-flex items-center gap-1.5"><Users className="size-4" aria-hidden />{item.expertCount > 0 ? t("itv.experts.completed", { completed: item.completedExpertCount, total: item.expertCount }) : t("itv.experts.noneSelected")}</span><time dateTime={item.updatedAt} className="inline-flex items-center gap-1.5"><CalendarDays className="size-4" aria-hidden />{new Date(item.updatedAt).toLocaleDateString(locale)}</time></>}
    primaryAction={<ActionButton asChild variant="primary"><Link href={withProjectId(action.href, projectId)}>{action.label}<ArrowRight className="size-4" aria-hidden /></Link></ActionButton>}
    management={<InterviewHistoryCardActions item={item} onChanged={onChanged} />}>
    {completion !== null && item.status !== "completed" && <div className="flex items-center gap-3">
      <div role="progressbar" aria-label={t("itv.experts.progress")} aria-valuemin={0} aria-valuemax={item.expertCount} aria-valuenow={Math.min(item.completedExpertCount, item.expertCount)} aria-valuetext={t("itv.experts.completed", { completed: item.completedExpertCount, total: item.expertCount })} className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
        <div className="h-full rounded-full bg-foreground" style={{ width: `${completion}%` }} />
      </div>
      <span className="min-w-9 text-right text-xs tabular-nums text-muted-foreground">{completion}%</span>
    </div>}
  </StudioHistoryCard>;
}

function historyPrimaryAction(item: DigitalInterviewHistoryRow, t: ReturnType<typeof useI18n>["t"]): { readonly label: string; readonly href: string } {
  if (item.kind === "quick") return { label: t("itv.continueChat"), href: `/itv/quick/${item.interviewId}` };
  // Only the owner can initialize a private studio. Collaborators keep the shared document path.
  const sharedDraft = item.canManage === false && item.status === "draft";
  const step = item.sourceStep ?? (sharedDraft ? "intake" : undefined);
  const blankDraft = step === "intake" && item.status === "draft" && !item.topic;
  if (step && (!blankDraft || sharedDraft)) return {
    label: step === "report" ? t("itv.viewReport") : t("itv.continue"),
    href: `/itv/${encodeURIComponent(item.interviewId)}/${step}`,
  };
  const detail = `/itv/${item.interviewId}/setup`;
  return {
    confirm_topic: { label: t("itv.confirmTopic"), href: detail },
    confirm_experts: { label: t("itv.confirmExperts"), href: detail },
    confirm_questions: { label: t("itv.confirmQuestions"), href: detail },
    continue_runs: { label: t("itv.continue"), href: detail },
    generate_report: { label: t("itv.generateReport"), href: detail },
    view_report: { label: t("itv.viewReport"), href: detail },
    retry: { label: t("itv.retry"), href: detail },
  }[item.primaryAction];
}

function ExpertContent({ projectId, state, preview = false, filtered, onRetry, onClearFilters }: { projectId?: string | null; state: LoadState<DigitalExpertCatalogRow>; preview?: boolean; filtered: boolean; onRetry: () => void; onClearFilters: () => void }) {
  const { t } = useI18n();
  if (state.kind === "loading") return <StatePanel>{t("itv.experts.loading")}</StatePanel>;
  if (state.kind === "error") return <StatePanel testId="itv-experts-error"><p>{t("itv.experts.error")}</p><ActionButton variant="outline" className="mt-4" onClick={onRetry}>{t("itv.experts.retry")}</ActionButton></StatePanel>;
  if (state.items.length === 0) return <StatePanel testId="itv-experts-empty"><p>{filtered ? t("itv.experts.filterEmpty") : t("itv.experts.empty")}</p>{filtered && <ActionButton variant="outline" className="mt-4" onClick={onClearFilters}>{t("itv.experts.viewAll")}</ActionButton>}</StatePanel>;
  return (
    <div className={RESOURCE_GRID_CLASS}>
      {state.items.map((expert) => (
        <ResourceCard
          key={expert.expertId}
          testId={`itv-expert-card-${expert.expertId}`}
          leading={<ExpertAvatarEditor expertId={expert.expertId} displayName={expert.displayName} compact />}
          title={expert.displayName}
          subtitle={expert.role}
          badges={preview ? <Badge tone="primary">{t("itv.experts.mock")}</Badge> : undefined}
          actions={
            <>
              <ActionButton asChild variant="primary">
                <Link data-testid={`itv-quick-${expert.expertId}`} href={withProjectId(`/itv/quick/new?expertId=${encodeURIComponent(expert.expertId)}`, projectId)}>{t("itv.experts.quick")}</Link>
              </ActionButton>
              <ActionButton asChild variant="outline">
                <Link href={withProjectId(`/itv/experts/${encodeURIComponent(expert.expertId)}`, projectId)}>{t("itv.experts.view")}</Link>
              </ActionButton>
            </>
          }
        >
          {expert.materialContextPackId && (
            <div className="rounded-lg bg-muted/60 p-3 text-11 text-muted-foreground">
              <span className="font-medium text-background-foreground">{t("itv.experts.boundary")}</span>{expert.materialBoundary}
            </div>
          )}
        </ResourceCard>
      ))}
    </div>
  );
}

function StatePanel({ testId, children }: { testId?: string; children: React.ReactNode }) {
  return <div data-testid={testId} className="flex min-h-40 flex-col items-center justify-center rounded-lg border border-dashed border-border bg-card p-4 text-center text-12 text-muted-foreground">{children}</div>;
}
