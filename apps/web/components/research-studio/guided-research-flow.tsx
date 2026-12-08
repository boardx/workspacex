"use client";
import { RESOURCE_GRID_CLASS, RESOURCE_PAGE_CLASS, ResourcePageHeader } from "@/components/ui/resource-card";
import { useI18n } from "@/lib/i18n/provider";
import { WorkflowActionButton } from "./research-workflow-actions";

import { tagInputLimits, research as researchTagContract } from "@repo/contracts";

import * as React from "react";
import { ResearchIntake, CREATE_DRAFT_KEY } from "./research-intake";
import { type HistorySort } from "@/components/studio/studio-history";
import { ResearchHistoryCard } from "./research-history-card";
import { ResearchPrototypeTips } from "./research-prototype-tips";
import { GuidedResearchSixStepShell } from "./guided-research-six-step-shell";
import { StudioHistoryManagement } from "@/components/studio/studio-history-management";
import { GuidedResearchLive } from "./guided-research-live";
import { ResearchLoading, ResearchProgress } from "./guided-research-presentation";
import {
  ArrowLeft, ArrowRight, BookOpen, Check, CheckCircle2, Circle, Download,
  FileSearch, FileText, Globe2, GripVertical, ListTree, Loader2, Pencil,
  LockKeyhole, Plus, Search, Sparkles, Target, Trash2, Mic, Upload,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { exportGuidedResearchReport } from "@/lib/guided-research-report-export";
import { GUIDED_RESEARCH_SIX_STEPS } from "@/lib/guided-research-six-step";
import {
  createGuidedResearchSession,
  getResearchRuntime,
  executeResearchRuntime,
  confirmResearchBrief,
  confirmResearchDirections,
  confirmResearchOutline,
  generateResearchDirections,
  generateResearchOutline,
  getGuidedResearchSession,
  getGuidedResearchWorkflow,
  executeGuidedResearchNodeCommand,
  listGuidedResearchSessions,
  updateGuidedResearchMetadata,
  deleteGuidedResearchSession,
  finishGuidedResearchCollection,
  completeGuidedResearchSession,
  type GuidedResearchDirection,
  type GuidedResearchOutlineSection,
  type GuidedResearchSession,
  type GuidedResearchWorkflowProjection,
} from "@/lib/guided-research-api";
import {
  GUIDED_REPORT_CITATIONS,
  GUIDED_RESEARCH_BRIEF,
  GUIDED_RESEARCH_OUTLINE,
  GUIDED_SEARCH_SOURCES,
  GUIDED_SEARCH_TASKS,
  type GuidedResearchStep,
} from "@/lib/mock/guided-research";
import {
  advanceDemoTask,
  clearGuidedResearchDemoState,
  decideDemoSource,
  loadGuidedResearchDemoState,
  saveGuidedResearchDemoState,
  type GuidedResearchDemoState,
} from "@/lib/mock/guided-research-demo-state";
import { guidedResearchRoute, researchStageHref } from "@/lib/guided-research-routes";
import { clampGuidedResearchStep, maxGuidedResearchStep } from "@/lib/guided-research-stage";
import { ProjectBreadcrumb, withProjectId } from "@/components/project/project-breadcrumb";
import { linkProjectResource } from "@/lib/live-project-resources";
import { clearResearchSkillState } from "@/lib/guided-research-skill-state";
import { GuidedResearchSkillAssistant } from "./guided-research-skill-assistant";
import { GuidedResearchStepLayout } from "./guided-research-step-layout";
import { TagFilterBar } from "@/components/ui/tag-filter-bar";
import { aggregateTags, matchesQuery, matchesTags, sameTag, searchPlaceholder } from "@/lib/tag-utils";
import { GuidedResearchCardProgress, GuidedResearchHomeSummary, guidedResearchHomePresentation, guidedResearchMatchesHomeFilter, type GuidedResearchHomeFilter } from "./guided-research-home-status";

const SESSION_REQUIRED_STEPS: readonly GuidedResearchStep[] = ["directions", "outline", "search", "report"];
const WORKFLOW_STEP_INDEX: Record<Exclude<GuidedResearchStep, "home">, number> = {
  brief: 1,
  directions: 2,
  outline: 3,
  search: 4,
  report: 5,
};

function clampSessionlessStep(step: GuidedResearchStep, sessionId?: string): GuidedResearchStep {
  return !sessionId && SESSION_REQUIRED_STEPS.includes(step) ? "home" : step;
}

function progressLabel(step: Exclude<GuidedResearchStep, "home">): string {
  return `${WORKFLOW_STEP_INDEX[step]}/5`;
}

function stageForStep(step: GuidedResearchStep) {
  switch (step) {
    case "brief": return "import";
    case "directions": return "topic";
    case "outline": return "plan";
    case "search": return "research";
    default: return "report";
  }
}

function stageToStep(stage: GuidedResearchSession["resumeStage"]): GuidedResearchStep {
  return stage === "researching" ? "search" : stage;
}

function requestId(prefix: string): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return `${prefix}-${crypto.randomUUID()}`;
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function workflowGraphVersion(workflow: GuidedResearchWorkflowProjection | null): number | null {
  return typeof workflow?.graphVersion === "number" ? workflow.graphVersion : null;
}

function briefNodeState(session: GuidedResearchSession | null, brief: typeof GUIDED_RESEARCH_BRIEF) {
  return {
    name: session?.title ?? brief.topic,
    tags: session?.tags ?? [],
    topic: brief.topic,
    objective: brief.goal,
    timeRange: brief.timeRange,
    geography: brief.region,
    focus: brief.focus,
  };
}

function outlineNodeState(sections: GuidedResearchOutlineSection[]) {
  return {
    sections: sections.map((item, order) => ({
      id: item.id,
      title: item.title,
      description: "",
      researchQuestions: [...item.questions],
      order,
    })),
  };
}

function researchNodeState(demoState: GuidedResearchDemoState) {
  const acceptedSourceIds: string[] = [];
  const excludedSourceIds: string[] = [];
  for (const [sourceId, decision] of Object.entries(demoState.sourceDecisions)) {
    if (decision === "accepted") acceptedSourceIds.push(sourceId);
    if (decision === "excluded") excludedSourceIds.push(sourceId);
  }
  return { acceptedSourceIds, excludedSourceIds };
}

async function restoreWorkflow(sessionId: string): Promise<GuidedResearchWorkflowProjection | null> {
  try {
    return await getGuidedResearchWorkflow(sessionId);
  } catch {
    return null;
  }
}

export function GuidedResearchFlow({
  step,
  sessionId,
  onStepChange,
  visualStage,
  projectId = null,
}: {
  step: GuidedResearchStep;
  sessionId?: string;
  onStepChange?: (step: GuidedResearchStep, sessionId?: string) => void;
  visualStage?: import("@/lib/guided-research-six-step").GuidedResearchVisualStage;
  /**
   * 项目中枢 B2-S2：从项目「研究洞察 › 深度研究」带 `?projectId=` 进来。新建会话成功后
   * `linkProjectResource` 挂回项目；站内 pushState 的地址续上 `projectId`，面包屑不断。
   */
  projectId?: string | null;
}) {
  const { t } = useI18n();
  const [restoredStep, setRestoredStep] = React.useState(() => clampSessionlessStep(step, sessionId));
  const [activeSessionId, setActiveSessionId] = React.useState(sessionId);
  const [activeVisualStage, setActiveVisualStage] = React.useState(visualStage);
  const [routeInput, setRouteInput] = React.useState({ sessionId, step });
  const [entryPending, setEntryPending] = React.useState(false);
  const [restoreFailed, setRestoreFailed] = React.useState(false);
  const [sessionSnapshot, setSessionSnapshot] = React.useState<GuidedResearchSession | null>(null);
  const [workflowSnapshot, setWorkflowSnapshot] = React.useState<GuidedResearchWorkflowProjection | null>(null);
  React.useEffect(() => {
    if (onStepChange) return;
    const restoreRoute = () => {
      // A mounted session owns its history transition so its unsaved-change guard runs first.
      if (activeSessionId && (window.location.pathname === "/research" || window.location.pathname.startsWith(`/research/${encodeURIComponent(activeSessionId)}/`))) return;
      const parts = window.location.pathname.split("/");
      const stages: Record<string, GuidedResearchStep> = { import: "brief", topic: "directions", plan: "outline", research: "search", chapters: "report", report: "report" };
      if (parts.length === 4 && stages[parts[3]!]) {
        setActiveSessionId(decodeURIComponent(parts[2]!));
        setRestoredStep(stages[parts[3]!]!);
        setActiveVisualStage(parts[3] as import("@/lib/guided-research-six-step").GuidedResearchVisualStage);
      } else if (window.location.pathname === "/research" || window.location.pathname === "/research/new") {
        setActiveSessionId(undefined);
        setRestoredStep(window.location.pathname === "/research/new" ? "brief" : "home");
      }
    };
    window.addEventListener("popstate", restoreRoute);
    return () => window.removeEventListener("popstate", restoreRoute);
  }, [activeSessionId, onStepChange]);
  React.useEffect(() => {
    setRestoredStep(clampSessionlessStep(step, sessionId));
    setActiveSessionId(sessionId);
    setActiveVisualStage(visualStage);
    setRouteInput({ sessionId, step });
    setEntryPending(false);
    setRestoreFailed(false);
    setSessionSnapshot(null);
    setWorkflowSnapshot(null);
  }, [sessionId, step, visualStage]);

  const navigate = (next: GuidedResearchStep, sessionId?: string) => {
    setEntryPending(false);
    const targetSessionId = next === "home" ? undefined : sessionId ?? activeSessionId;
    if (onStepChange) return onStepChange(next, targetSessionId);
    setRestoredStep(next);
    setActiveSessionId(targetSessionId);
    const targetStage = stageForStep(next);
    setActiveVisualStage(targetSessionId ? targetStage : undefined);
    window.history.pushState({}, "", withProjectId(targetSessionId ? researchStageHref(targetSessionId, targetStage) : next === "home" ? "/research" : "/research/new", projectId));
  };

  const hasCurrentSessionSnapshot = sessionSnapshot?.sessionId === activeSessionId;
  const restoringSession = Boolean(activeSessionId) && !hasCurrentSessionSnapshot && !restoreFailed;
  const restorationBlocked = restoringSession || restoreFailed;

  // URL props initialize navigation; local Back must be able to clear them.
  const routeChanged = routeInput.sessionId !== sessionId || routeInput.step !== step;
  const runtimeSessionId = routeChanged ? sessionId : activeSessionId;
  if (runtimeSessionId) {
    const live = <GuidedResearchLive sessionId={runtimeSessionId} researchName={sessionSnapshot?.sessionId === runtimeSessionId ? sessionSnapshot.title : undefined} visualStage={activeVisualStage} initialNode={restoredStep === "home" ? undefined : restoredStep === "search" ? "research" : restoredStep} onBack={() => navigate("home")} />;
    return projectId ? <div className="flex min-h-0 flex-col"><ProjectBreadcrumb projectId={projectId} sub="research" className="px-4 pt-4" />{live}</div> : live;
  }

  const content = (
    <div className={restoredStep === "home" ? undefined : "p-4"}>
    <ProjectBreadcrumb projectId={projectId} sub="research" className={restoredStep === "home" ? undefined : "mb-2"} />
    <div
      className="mx-auto flex w-full max-w-none flex-col gap-4 pb-8"
      data-testid={restorationBlocked ? "research-session-restore" : `research-flow-${restoredStep}`}
      data-layout="signed-desktop"
    >
      {restoringSession ? (
        <p className="rounded-md border border-border bg-muted p-3 text-12 text-muted-foreground" data-testid="research-session-restore-loading" role="status">正在恢复研究会话…</p>
      ) : restoreFailed ? (
        <p className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-12 text-destructive" data-testid="research-session-restore-error">研究会话恢复失败，请返回首页后重试。</p>
      ) : (
        <>
          {entryPending && <p role="status">{t("research.intake.analyzing")}</p>}
          {restoredStep === "home" && <ResearchHome onNavigate={navigate} projectId={projectId} />}
          {restoredStep === "brief" && <BriefScreen onPending={setEntryPending} projectId={projectId} sessionId={activeSessionId} session={sessionSnapshot} workflow={workflowSnapshot} onSession={setSessionSnapshot} onWorkflow={setWorkflowSnapshot} onNavigate={navigate} />}
          {restoredStep === "directions" && <DirectionsScreen sessionId={activeSessionId} session={sessionSnapshot} workflow={workflowSnapshot} onSession={setSessionSnapshot} onWorkflow={setWorkflowSnapshot} onNavigate={navigate} />}
          {restoredStep === "outline" && <OutlineScreen sessionId={activeSessionId} session={sessionSnapshot} workflow={workflowSnapshot} onSession={setSessionSnapshot} onWorkflow={setWorkflowSnapshot} onNavigate={navigate} />}
          {restoredStep === "search" && <SearchScreen sessionId={activeSessionId} session={sessionSnapshot} workflow={workflowSnapshot} onSession={setSessionSnapshot} onWorkflow={setWorkflowSnapshot} onNavigate={navigate} />}
          {restoredStep === "report" && <ReportScreen sessionId={activeSessionId} session={sessionSnapshot} workflow={workflowSnapshot} onSession={setSessionSnapshot} onWorkflow={setWorkflowSnapshot} onNavigate={navigate} />}
        </>
      )}
    </div>
    </div>
  );
  return restoredStep === "home" ? content : <GuidedResearchSixStepShell researchName={sessionSnapshot?.title ?? sessionSnapshot?.brief.topic} current={entryPending ? "topic" : "import"} available={["import"]} onBack={() => navigate("home")} onNavigate={() => undefined} main={content} />;
}

function FlowProgress({ step, maxStep, onBack, onNavigate }: {
  step: GuidedResearchStep;
  maxStep: GuidedResearchStep;
  onBack: () => void;
  onNavigate: (step: GuidedResearchStep) => void;
}) {
  const steps: Array<{ id: GuidedResearchStep; label: string }> = [
    { id: "brief", label: GUIDED_RESEARCH_SIX_STEPS[0].label },
    { id: "directions", label: GUIDED_RESEARCH_SIX_STEPS[1].label },
    { id: "outline", label: GUIDED_RESEARCH_SIX_STEPS[2].label },
    { id: "search", label: GUIDED_RESEARCH_SIX_STEPS[3].label },
    { id: "report", label: GUIDED_RESEARCH_SIX_STEPS[5].label },
  ];
  const current = steps.findIndex((item) => item.id === step);
  const maximum = steps.findIndex((item) => item.id === maxStep);
  return (
    <div className="rounded-lg border border-border bg-card px-3 py-2" data-density="compact" data-testid="research-flow-progress">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="sm" onClick={onBack} data-testid="research-flow-back"><ArrowLeft className="h-4 w-4" aria-hidden />返回</Button>
        <div className="grid min-w-0 flex-1 grid-cols-5 gap-2">
          {steps.map((item, index) => (
            <div key={item.id} className="flex min-w-0 items-center gap-2">
              <button
                type="button"
                disabled={index > maximum}
                aria-current={index === current ? "step" : undefined}
                onClick={() => onNavigate(item.id)}
                className={cn(
                  "flex min-w-0 items-center gap-2 text-left disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-foreground",
                  index === current ? "font-medium text-background-foreground" : "text-muted-foreground",
                )}
              >
                <span className={cn(
                  "flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-10 transition-colors",
                  index < current && "border-primary bg-primary text-primary-foreground",
                  index === current && "border-primary bg-accent text-accent-foreground",
                  index > current && "border-border text-muted-foreground",
                )}>{index < current ? <Check className="h-3 w-3" aria-hidden /> : index > maximum ? <LockKeyhole className="h-3 w-3" aria-hidden /> : index + 1}</span>
                <span className="truncate text-11">{item.label}</span>
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function PageHeading({ eyebrow, title, description, action }: { eyebrow: string; title: string; description: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
      <div className="space-y-1">
        <p className="text-11 font-medium uppercase tracking-wider text-primary">{eyebrow}</p>
        <h1 className="text-24 font-semibold tracking-tight text-background-foreground">{title}</h1>
        <p className="max-w-2xl text-13 leading-relaxed text-muted-foreground">{description}</p>
      </div>
      {action}
    </div>
  );
}

function ResearchHome({ onNavigate, projectId = null }: { onNavigate: (step: GuidedResearchStep, sessionId?: string) => void; projectId?: string | null }) {
  const { t, locale } = useI18n();
  const createHref = withProjectId("/research/new", projectId);
  const [history, setHistory] = React.useState<GuidedResearchSession[] | null>(null);
  const historyRegion = React.useRef<HTMLElement>(null);
  const retryFocus = React.useRef(false);
  const [loadFailed, setLoadFailed] = React.useState(false);
  const startResearch = () => {
    clearResearchSkillState("pending-brief");
    window.sessionStorage.removeItem(CREATE_DRAFT_KEY);
  };
  const [selectedTags, setSelectedTags] = React.useState<readonly string[]>([]);
  const [statusFilter, setStatusFilter] = React.useState<GuidedResearchHomeFilter>();
  const searchInput = React.useRef<HTMLInputElement>(null);
  const [query, setQuery] = React.useState("");
  const [sort, setSort] = React.useState<HistorySort>("recent");
  const [revision, setRevision] = React.useState(0);
  const [notice, setNotice] = React.useState<"updated" | "removed" | null>(null);
  React.useEffect(() => {
    let active = true;
    setLoadFailed(false);
    listGuidedResearchSessions().then(result => {
      if (!active) return;
      setHistory(result.items);
    })
      .catch(() => { if (active) setLoadFailed(true); });
    return () => { active = false; };
  }, [revision]);
  React.useEffect(() => {
    if (history && !loadFailed && retryFocus.current) {
      retryFocus.current = false;
      if (document.activeElement === document.body) historyRegion.current?.focus();
    }
  }, [history, loadFailed]);
  const tagUsage = React.useMemo(() => aggregateTags(history ?? []), [history]);
  const tagOptions = React.useMemo(() => Array.from(tagUsage, ([tag, count]) => ({ tag, count })), [tagUsage]);
  React.useEffect(() => {
    setSelectedTags(current => {
      const next = current.flatMap(selected => tagOptions.find(option => sameTag(option.tag, selected))?.tag ?? []);
      return next.length === current.length && next.every((tag, index) => tag === current[index]) ? current : next;
    });
  }, [tagOptions]);
  const visible = (history ?? []).filter(item => guidedResearchMatchesHomeFilter(item, statusFilter) && matchesTags(item.tags, selectedTags) &&
    matchesQuery(query, [item.title, item.brief.topic, item.brief.goal], item.tags))
    .sort((a, b) => (Date.parse(b.updatedAt) - Date.parse(a.updatedAt)) * (sort === "recent" ? 1 : -1));
  const resultCount = history === null ? undefined
    : visible.length !== history.length
      ? t("research.home.matchCount", { visible: visible.length, total: history.length })
      : t("research.home.count", { count: history.length });
  return <section data-testid="research-home-page" data-reference-layout="research-list" className={`${RESOURCE_PAGE_CLASS} flex flex-col gap-4`}>
    <ResourcePageHeader
      title={t("navigation.research")}
      meta={resultCount}
      action={<WorkflowActionButton type="button" variant="primary" data-testid="research-create" asChild>
        <a href={createHref} onClick={startResearch}><Plus className="size-4" aria-hidden />{t("research.home.create")}</a>
      </WorkflowActionButton>}
    />
    <label className="relative block w-full sm:max-w-md">
      <span className="sr-only">{t("research.home.search")}</span>
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
      <Input ref={searchInput} data-testid="research-history-search" maxLength={100} value={query} onChange={event => setQuery(event.target.value)}
        placeholder={searchPlaceholder(t("research.business"), locale)} className="h-9 pl-9" />
    </label>
    <div className="flex flex-wrap items-center gap-3"><TagFilterBar tags={tagOptions} selected={selectedTags} onChange={setSelectedTags} prefix="research-history" business={t("research.business")} /><Button variant="ghost" className="ml-auto" data-testid="research-history-sort" aria-label={t("research.home.sort", { sort: t(sort === "recent" ? "research.home.recent" : "research.home.oldest") })} onClick={() => setSort(sort === "recent" ? "oldest" : "recent")}>{t(sort === "recent" ? "research.home.recent" : "research.home.oldest")}</Button></div>
    {history && history.length > 0 && <details><summary className="cursor-pointer text-sm text-muted-foreground">{t("research.home.statusFilter")}{statusFilter && ` · ${t(({ active: "ui.inProgress", attention: "research.summary.attention", completed: "ui.completed" } as const)[statusFilter])}`}</summary><div className="mt-3"><GuidedResearchHomeSummary sessions={history} selectedFilter={statusFilter} onFilterChange={setStatusFilter} /></div></details>}
    {notice && <p role="status" data-testid="research-history-saved" className="text-12 text-success">{t(notice === "updated" ? "research.home.updated" : "research.home.removed")}</p>}
    <section ref={historyRegion} tabIndex={-1} aria-busy={history === null && !loadFailed} className="space-y-3" data-testid="research-history" aria-label={t("research.home.history")}>
      {history === null && !loadFailed && <div data-testid="research-history-loading" className={`${RESOURCE_GRID_CLASS} animate-pulse`}>{[1,2,3,4].map(key => <div key={key} className="h-64 rounded-lg bg-muted" />)}</div>}
      {loadFailed && <div role="alert" data-testid="research-history-error" className="rounded-lg border border-destructive p-6 text-12 text-destructive">{t("research.home.loadFailed")}<Button variant="outline" className="ml-3" onClick={() => { retryFocus.current = true; setRevision(value => value + 1); }}>{t("ui.retry")}</Button></div>}
      {history && visible.length === 0 && !loadFailed && <div data-testid="research-history-empty" className="flex min-h-64 flex-col items-center justify-center gap-4 rounded-lg border border-dashed p-6 text-center text-12 text-muted-foreground"><p>{t(history.length ? statusFilter ? "research.home.noStatusMatches" : "research.home.noMatches" : "research.home.empty")}</p>{statusFilter || selectedTags.length > 0 || query.trim() ? <Button variant="outline" onClick={() => { if (statusFilter) setStatusFilter(undefined); else { setSelectedTags([]); setQuery(""); } searchInput.current?.focus(); }}>{t(statusFilter ? "research.home.clearStatus" : "research.home.clearFilters")}</Button> : null}</div>}
      {visible.length > 0 && <div className={RESOURCE_GRID_CLASS}>{visible.map(item => {
        const presentation = guidedResearchHomePresentation(item, locale);
        const completed = item.status === "completed";
        const nextStep = completed ? "report" : stageToStep(item.resumeStage);
        const hasUpdateDate = Number.isFinite(Date.parse(item.updatedAt));
        return <ResearchHistoryCard key={item.sessionId} testId={`research-history-${item.sessionId}`} title={item.title}
        status={<Badge tone={presentation.statusTone}>{presentation.statusLabel}</Badge>}
        description={item.brief.goal} tags={item.tags}
        metadata={<>
          <span>{t("research.sources.count", { count: item.sourceCount })}</span>
          <time dateTime={hasUpdateDate ? item.updatedAt : undefined}>
            {hasUpdateDate ? t("research.home.updatedAt", { date: new Date(item.updatedAt).toLocaleDateString(locale) }) : t("research.home.unknownUpdate")}
          </time>
        </>}
        primaryAction={<WorkflowActionButton variant="primary" asChild data-testid={`${completed ? "research-view" : "research-continue"}-${item.sessionId}`}>
          <a href={withProjectId(guidedResearchRoute(item.sessionId, stageForStep(nextStep)), projectId)} onClick={(event) => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            onNavigate(nextStep, item.sessionId);
          }}>{presentation.action}</a>
        </WorkflowActionButton>}
        management={<StudioHistoryManagement tagLimits={tagInputLimits(researchTagContract.GuidedResearchMetadata.shape.tags)} business={t("research.business")} prefix="research" id={item.sessionId} name={item.title} tags={item.tags} knownTags={tagUsage} deleteDescription={t("research.home.deleteDescription")}
          onSave={async draft => { const saved = await updateGuidedResearchMetadata(item.sessionId, { title: draft.name, tags: [...draft.tags] }); setHistory(current => current?.map(row => row.sessionId === saved.sessionId ? saved : row) ?? null); setNotice("updated"); setRevision(value => value + 1); }}
          onDelete={async () => { await deleteGuidedResearchSession(item.sessionId); setHistory(current => current?.filter(row => row.sessionId !== item.sessionId) ?? null); setNotice("removed"); }} />}>
        <GuidedResearchCardProgress session={item} />
      </ResearchHistoryCard>; })}</div>}
    </section>
  </section>;
}

function BriefScreen({ projectId = null, ...props }: React.ComponentProps<typeof ResearchIntake> & { projectId?: string | null }) {
  return <ResearchIntake {...props} initialBrief={GUIDED_RESEARCH_BRIEF} onClear={(id) => { if (id) clearGuidedResearchDemoState(id); else clearResearchSkillState("pending-brief"); }} onCreated={async (sessionId) => {
    // 项目中枢 B2-S2：会话已存在就先挂回项目；挂失败不影响研究流程（项目页可用「关联已有」补挂）。
    if (!projectId) return;
    try { await linkProjectResource({ projectId, kind: "guided_research", resourceId: sessionId }); } catch { /* 项目页可补挂 */ }
  }} />;
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return <label className="flex flex-col gap-1.5 text-12 font-medium text-background-foreground">{label}{hint && <span className="font-normal text-muted-foreground">{hint}</span>}{children}</label>;
}

function DirectionsScreen({ sessionId, session, workflow, onSession, onWorkflow, onNavigate }: {
  sessionId?: string; session: GuidedResearchSession | null; workflow: GuidedResearchWorkflowProjection | null; onSession: (session: GuidedResearchSession) => void; onWorkflow: (workflow: GuidedResearchWorkflowProjection | null) => void;
  onNavigate?: (step: GuidedResearchStep, sessionId?: string) => void;
}) {
  const [directions, setDirections] = React.useState<GuidedResearchDirection[]>([]);
  const [candidateVersion, setCandidateVersion] = React.useState<number | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [saveFailed, setSaveFailed] = React.useState(false);
  const apply = React.useCallback((next: GuidedResearchSession) => {
    onSession(next);
    const version = next.directions.versions.find((item) => item.version === next.directions.candidateVersion)
      ?? next.directions.versions.find((item) => item.version === next.directions.confirmedVersion);
    setCandidateVersion(next.directions.candidateVersion);
    setDirections((version?.items ?? []).map((item) => ({ ...item })));
  }, [onSession]);
  React.useEffect(() => {
    if (!sessionId || !session) return;
    if (session.directions.candidateVersion !== null) {
      if (candidateVersion !== session.directions.candidateVersion) apply(session);
      return;
    }
    if (candidateVersion === null && directions.length === 0) {
      void (async () => {
        const graphVersion = workflowGraphVersion(workflow);
        if (graphVersion === null || directions.length === 0) return generateResearchDirections(sessionId);
        const projection = await executeGuidedResearchNodeCommand(sessionId, {
          node: "directions",
          action: "generate",
          requestId: requestId("directions-generate"),
          expectedGraphVersion: graphVersion,
          nodeState: { directions: [] },
        });
        onWorkflow(projection);
        return getGuidedResearchSession(sessionId);
      })().then(apply).catch(() => undefined);
    }
  }, [apply, candidateVersion, directions.length, onWorkflow, session, sessionId, workflow]);
  const patch = (id: string, update: Partial<GuidedResearchDirection>) => setDirections((items) => items.map((item) => item.id === id ? { ...item, ...update } : item));
  const add = () => setDirections((items) => [...items, { id: `d${items.length + 1}`, title: "新的研究方向", description: "补充这个方向需要回答的核心问题。", enabled: true, order: items.length }]);
  const regenerate = async () => {
    if (!sessionId) return;
    setSubmitting(true);
    try {
      const graphVersion = workflowGraphVersion(workflow);
      if (graphVersion === null) {
        apply(await generateResearchDirections(sessionId));
      } else {
        const projection = await executeGuidedResearchNodeCommand(sessionId, {
          node: "directions",
          action: "generate",
          requestId: requestId("directions-generate"),
          expectedGraphVersion: graphVersion,
          nodeState: { directions: directions.map((item, order) => ({ ...item, order })) },
        });
        onWorkflow(projection);
        apply(await getGuidedResearchSession(sessionId));
      }
    } finally { setSubmitting(false); }
  };
  const confirm = async () => {
    if (!sessionId || candidateVersion === null) return;
    setSubmitting(true);
    setSaveFailed(false);
    try {
      const nodeState = { directions: directions.map((item, order) => ({ ...item, order })) };
      const graphVersion = workflowGraphVersion(workflow);
      const updated = graphVersion === null
        ? await confirmResearchDirections(sessionId, { candidateVersion, directions: nodeState.directions })
        : await executeGuidedResearchNodeCommand(sessionId, {
          node: "directions",
          action: "confirm",
          requestId: requestId("directions-confirm"),
          expectedGraphVersion: graphVersion,
          nodeState,
        }).then(async (projection) => {
          onWorkflow(projection);
          return getGuidedResearchSession(sessionId);
        });
      apply(updated);
      clearGuidedResearchDemoState(sessionId);
      onNavigate?.("outline", sessionId);
    }
    catch { setSaveFailed(true); }
    finally { setSubmitting(false); }
  };
  return (
    <GuidedResearchStepLayout
      assistant={
        <GuidedResearchSkillAssistant
          step="directions"
          progressLabel={progressLabel("directions")}
          sessionKey={`${sessionId ?? "pending"}:directions`}
          snapshot={{ step: "directions", value: directions }}
          onSnapshotChange={(next) => {
            if (next.step === "directions") setDirections(next.value);
          }}
        />
      }
    >
      <div className="flex min-w-0 flex-col gap-4" data-density="compact-step">
      <PageHeading eyebrow="Step 2 · Directions" title="编辑研究方向" description="AI 根据主题生成了互补方向。重新生成只创建候选版本，不会覆盖最近一次人工确认。" action={<Button variant="outline" disabled={submitting || !sessionId} onClick={() => void regenerate()} data-testid="research-regenerate-directions"><Sparkles className="h-4 w-4" aria-hidden />重新生成</Button>} />
      {session && maxGuidedResearchStep(session) !== "directions" && <p className="rounded-md border border-warning/30 bg-warning/5 p-3 text-12 text-warning-foreground">重新确认后，后续演示结果将重新生成。</p>}
      <div className="space-y-3" data-testid="research-directions">
        {directions.map((direction, index) => <Card key={direction.id} className={cn("transition-colors", !direction.enabled && "bg-muted")} data-testid={`research-direction-${direction.id}`}><CardContent className="flex gap-3 p-4"><GripVertical className="mt-2 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden /><Button variant="outline" size="icon" aria-label={`启用方向 ${index + 1}`} onClick={() => patch(direction.id, { enabled: !direction.enabled })} className="mt-1 h-6 w-6 shrink-0">{direction.enabled && <Check className="h-3 w-3" aria-hidden />}</Button><div className="min-w-0 flex-1 space-y-2"><Input value={direction.title} onChange={(event) => patch(direction.id, { title: event.target.value })} data-testid={`research-direction-title-${direction.id}`} aria-label={`研究方向 ${index + 1} 标题`} /><Textarea value={direction.description} onChange={(event) => patch(direction.id, { description: event.target.value })} data-testid={`research-direction-description-${direction.id}`} aria-label={`研究方向 ${index + 1} 描述`} /></div><Button variant="ghost" size="icon" aria-label={`删除方向 ${index + 1}`} onClick={() => setDirections((items) => items.filter((item) => item.id !== direction.id))}><Trash2 className="h-4 w-4" aria-hidden /></Button></CardContent></Card>)}
        <Button variant="outline" className="w-full border-dashed" onClick={add} data-testid="research-add-direction"><Plus className="h-4 w-4" aria-hidden />添加研究方向</Button>
      </div>
      {saveFailed && <p className="text-12 text-destructive" role="alert">研究方向保存失败，请重试。</p>}
      <div className="flex justify-end"><Button variant="primary" disabled={submitting || candidateVersion === null || !directions.some((item) => item.enabled)} onClick={() => void confirm()} data-testid="research-confirm-directions">生成报告大纲<ArrowRight className="h-4 w-4" aria-hidden /></Button></div>
      </div>
    </GuidedResearchStepLayout>
  );
}

function OutlineScreen({ sessionId, session, workflow, onSession, onWorkflow, onNavigate }: {
  sessionId?: string; session: GuidedResearchSession | null; workflow: GuidedResearchWorkflowProjection | null; onSession: (session: GuidedResearchSession) => void; onWorkflow: (workflow: GuidedResearchWorkflowProjection | null) => void;
  onNavigate?: (step: GuidedResearchStep, sessionId?: string) => void;
}) {
  const [sections, setSections] = React.useState<GuidedResearchOutlineSection[]>([]);
  const [candidateVersion, setCandidateVersion] = React.useState<number | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [saveFailed, setSaveFailed] = React.useState(false);
  const apply = React.useCallback((next: GuidedResearchSession) => {
    onSession(next);
    const version = next.outline.versions.find((item) => item.version === next.outline.candidateVersion)
      ?? next.outline.versions.find((item) => item.version === next.outline.confirmedVersion);
    setCandidateVersion(next.outline.candidateVersion);
    setSections((version?.items ?? []).map((item) => ({ ...item, questions: [...item.questions] })));
  }, [onSession]);
  React.useEffect(() => {
    if (!sessionId || !session) return;
    if (session.outline.candidateVersion !== null) {
      if (candidateVersion !== session.outline.candidateVersion) apply(session);
      return;
    }
    if (candidateVersion === null && sections.length === 0) {
      void (async () => {
        const graphVersion = workflowGraphVersion(workflow);
        if (graphVersion === null || sections.length === 0) return generateResearchOutline(sessionId);
        const projection = await executeGuidedResearchNodeCommand(sessionId, {
          node: "outline",
          action: "generate",
          requestId: requestId("outline-generate"),
          expectedGraphVersion: graphVersion,
          nodeState: outlineNodeState(sections),
        });
        onWorkflow(projection);
        return getGuidedResearchSession(sessionId);
      })().then(apply).catch(() => undefined);
    }
  }, [apply, candidateVersion, onWorkflow, sections, sections.length, session, sessionId, workflow]);
  const patchTitle = (id: string, title: string) => setSections((items) => items.map((item) => item.id === id ? { ...item, title } : item));
  const add = () => setSections((items) => [...items, { id: `o${items.length + 1}`, title: "新增章节", questions: ["这一章需要回答什么？"], enabled: true, order: items.length }]);
  const regenerate = async () => {
    if (!sessionId) return;
    setSubmitting(true);
    try {
      const graphVersion = workflowGraphVersion(workflow);
      if (graphVersion === null || sections.length === 0) {
        apply(await generateResearchOutline(sessionId));
      } else {
        const projection = await executeGuidedResearchNodeCommand(sessionId, {
          node: "outline",
          action: "generate",
          requestId: requestId("outline-generate"),
          expectedGraphVersion: graphVersion,
          nodeState: outlineNodeState(sections),
        });
        onWorkflow(projection);
        apply(await getGuidedResearchSession(sessionId));
      }
    } finally { setSubmitting(false); }
  };
  const confirm = async () => {
    if (!sessionId || candidateVersion === null) return;
    setSubmitting(true);
    setSaveFailed(false);
    try {
      const legacyOutline = sections.map((item, order) => ({ ...item, order }));
      const graphVersion = workflowGraphVersion(workflow);
      const updated = graphVersion === null
        ? await confirmResearchOutline(sessionId, { candidateVersion, outline: legacyOutline })
        : await executeGuidedResearchNodeCommand(sessionId, {
          node: "outline",
          action: "confirm",
          requestId: requestId("outline-confirm"),
          expectedGraphVersion: graphVersion,
          nodeState: outlineNodeState(legacyOutline),
        }).then(async (projection) => {
          onWorkflow(projection);
          return getGuidedResearchSession(sessionId);
        });
      apply(updated);
      clearGuidedResearchDemoState(sessionId);
      onNavigate?.("search", sessionId);
    }
    catch { setSaveFailed(true); }
    finally { setSubmitting(false); }
  };
  return (
    <GuidedResearchStepLayout
      assistant={
        <GuidedResearchSkillAssistant
          step="outline"
          progressLabel={progressLabel("outline")}
          sessionKey={`${sessionId ?? "pending"}:outline`}
          snapshot={{ step: "outline", value: sections }}
          onSnapshotChange={(next) => {
            if (next.step === "outline") setSections(next.value);
          }}
        />
      }
    >
      <div className="flex min-w-0 flex-col gap-4" data-density="compact-step">
      <PageHeading eyebrow="Step 3 · Outline" title="确认报告大纲" description="大纲决定 Web Search 的任务拆分与报告结构。重新生成不会覆盖最近一次人工确认。" action={<Button variant="outline" disabled={submitting || !sessionId} onClick={() => void regenerate()} data-testid="research-regenerate-outline"><Sparkles className="h-4 w-4" aria-hidden />重新生成</Button>} />
      {session && maxGuidedResearchStep(session) !== "outline" && <p className="rounded-md border border-warning/30 bg-warning/5 p-3 text-12 text-warning-foreground">重新确认后，后续演示结果将重新生成。</p>}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="space-y-3" data-testid="research-outline">
          {sections.map((section, index) => <Card key={section.id} data-testid={`research-outline-${section.id}`}><CardContent className="flex gap-3 p-4"><GripVertical className="mt-2 h-4 w-4 text-muted-foreground" aria-hidden /><span className="mt-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-muted text-10 font-semibold">{index + 1}</span><div className="min-w-0 flex-1 space-y-2"><Input value={section.title} onChange={(event) => patchTitle(section.id, event.target.value)} data-testid={`research-outline-title-${section.id}`} aria-label={`大纲章节 ${index + 1}`} /><div className="flex flex-wrap gap-1.5">{section.questions.map((question) => <Badge key={question} tone="outline">{question}</Badge>)}</div></div><Pencil className="mt-2 h-4 w-4 text-muted-foreground" aria-hidden /></CardContent></Card>)}
          <Button variant="outline" className="w-full border-dashed" onClick={add} data-testid="research-add-outline"><Plus className="h-4 w-4" aria-hidden />添加章节</Button>
        </div>
        <Card className="h-fit"><CardHeader><CardTitle className="flex items-center gap-2 text-14"><ListTree className="h-4 w-4" aria-hidden />研究计划摘要</CardTitle></CardHeader><CardContent className="space-y-3 text-11 text-muted-foreground"><div className="flex justify-between"><span>报告章节</span><strong className="text-background-foreground">{sections.length}</strong></div><div className="flex justify-between"><span>研究问题</span><strong className="text-background-foreground">{sections.reduce((sum, item) => sum + item.questions.length, 0)}</strong></div><div className="flex justify-between"><span>预计检索</span><strong className="text-background-foreground">20–30 个来源</strong></div><p className="rounded-md bg-muted p-3 text-10 leading-relaxed">开始后系统会按章节并行搜索，过程中可离开页面，稍后从研究首页继续。</p></CardContent></Card>
      </div>
      {saveFailed && <p className="text-12 text-destructive" role="alert">报告大纲保存失败，请重试。</p>}
      <div className="flex justify-end"><Button variant="primary" disabled={submitting || candidateVersion === null || !sections.some((item) => item.enabled && item.title.trim())} onClick={() => void confirm()} data-testid="research-start-search"><Search className="h-4 w-4" aria-hidden />按此大纲开始研究</Button></div>
      </div>
    </GuidedResearchStepLayout>
  );
}

function SearchScreen({
  sessionId,
  session,
  workflow,
  onSession,
  onWorkflow,
  onNavigate,
}: {
  sessionId?: string;
  session: GuidedResearchSession | null;
  workflow: GuidedResearchWorkflowProjection | null;
  onSession: (session: GuidedResearchSession) => void;
  onWorkflow: (workflow: GuidedResearchWorkflowProjection | null) => void;
  onNavigate: (step: GuidedResearchStep, sessionId?: string) => void;
}) {
  const sessionKey = sessionId ?? "demo-search";
  const [demoState, setDemoState] = React.useState<GuidedResearchDemoState>(() => loadGuidedResearchDemoState(sessionKey));
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  React.useEffect(() => {
    setDemoState(loadGuidedResearchDemoState(sessionKey));
    setSubmitting(false);
    setError(null);
  }, [sessionKey]);

  const persist = (next: GuidedResearchDemoState) => {
    setDemoState(next);
    saveGuidedResearchDemoState(next);
  };
  const incompleteTasks = GUIDED_SEARCH_TASKS.filter((task) => !demoState.completedTaskIds.includes(task.id));
  const completedTaskCount = GUIDED_SEARCH_TASKS.length - incompleteTasks.length;
  const progress = sessionId ? Math.round((completedTaskCount / GUIDED_SEARCH_TASKS.length) * 100) : 68;
  const acceptedSourceCount = Object.values(demoState.sourceDecisions).filter((decision) => decision === "accepted").length;
  const completeCollection = async () => {
    if (!sessionId || incompleteTasks.length > 0 || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const graphVersion = workflowGraphVersion(workflow);
      const nextSession = graphVersion === null
        ? await finishGuidedResearchCollection(sessionId, { sourceCount: acceptedSourceCount })
        : await executeGuidedResearchNodeCommand(sessionId, {
          node: "research",
          action: "complete",
          requestId: requestId("research-complete"),
          expectedGraphVersion: graphVersion,
          nodeState: researchNodeState(demoState),
        }).then(async (projection) => {
          onWorkflow(projection);
          return getGuidedResearchSession(sessionId);
        });
      onSession(nextSession);
      onNavigate("report", sessionId);
    } catch {
      setError("生成演示研究报告失败，请重试。");
    } finally {
      setSubmitting(false);
    }
  };
  return (
    <GuidedResearchStepLayout
      assistant={
        <GuidedResearchSkillAssistant
          step="search"
          progressLabel={progressLabel("search")}
          sessionKey={`${sessionKey}:search`}
          snapshot={{ step: "search", value: demoState }}
          onSnapshotChange={(next) => { if (next.step === "search") persist(next.value); }}
        />
      }
    >
      <div className="flex min-w-0 flex-col gap-4" data-density="compact-step">
      <PageHeading eyebrow="Step 4 · Web Search" title="正在检索与交叉验证" description="你可以离开此页面。任务进度、已找到的来源和当前查询都会保存，回来后可继续查看。" action={<Badge tone="warning"><Loader2 className="mr-1 h-3 w-3 animate-spin" aria-hidden />研究进行中</Badge>} />
      <p className="rounded-md border border-warning/30 bg-warning/5 p-3 text-12 text-warning-foreground">演示检索结果，不代表真实 Web Search</p>
      <Card data-testid="research-search-summary"><CardContent className="space-y-4 p-5"><div className="flex items-end justify-between"><div><p className="text-12 text-muted-foreground">整体进度</p><p className="text-24 font-semibold">{progress}%</p></div><p className="text-11 text-muted-foreground">已完成 {completedTaskCount} / {GUIDED_SEARCH_TASKS.length} 项演示任务</p></div><div data-testid="research-search-progress" data-progress={progress}><Progress value={progress} /></div><div className="flex items-start gap-3 rounded-md border border-primary/20 bg-accent p-3"><Globe2 className="mt-0.5 h-4 w-4 text-primary" aria-hidden /><div><p className="text-10 uppercase tracking-wide text-muted-foreground">当前查询</p><p className="mt-1 text-12 font-medium" data-testid="research-current-query">Germany utility-scale battery storage market 2025</p></div></div></CardContent></Card>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <Card><CardHeader><CardTitle className="text-14">按大纲执行</CardTitle></CardHeader><CardContent className="space-y-2">{GUIDED_SEARCH_TASKS.map((task) => { const complete = demoState.completedTaskIds.includes(task.id); return <div key={task.id} className="flex items-center gap-3 rounded-md border border-border p-3" data-testid={`research-task-${task.id}`}>{complete ? <CheckCircle2 className="h-4 w-4 text-success" aria-hidden /> : <Circle className="h-4 w-4 text-muted-foreground" aria-hidden />}<div className="min-w-0 flex-1"><p className="text-12 font-medium">{task.label}</p><p className="text-10 text-muted-foreground">{complete ? "已完成演示检索" : "等待完成演示检索"}</p></div>{complete ? <Badge tone="outline">已完成</Badge> : <Button type="button" size="sm" variant="outline" onClick={() => persist(advanceDemoTask(demoState, task.id))}>完成演示检索</Button>}</div>; })}</CardContent></Card>
        <Card><CardHeader><CardTitle className="flex items-center gap-2 text-14"><FileSearch className="h-4 w-4" aria-hidden />演示来源</CardTitle></CardHeader><CardContent className="space-y-3">{GUIDED_SEARCH_SOURCES.map((source) => { const decision = demoState.sourceDecisions[source.id]; return <article key={source.id} className="space-y-2 border-b border-border pb-3 last:border-0 last:pb-0" data-testid={`research-source-${source.id}`}><div className="flex items-center justify-between gap-2"><span className="text-10 text-primary">{source.domain}</span><Badge tone="outline">{source.confidence}可信</Badge></div><p className="text-11 font-medium leading-relaxed">{source.title}</p><div className="flex items-center justify-between gap-2"><span className="text-10 text-muted-foreground">{source.kind}</span>{decision ? <Badge tone={decision === "accepted" ? "primary" : "neutral"}>{decision === "accepted" ? "已保留" : "已排除"}</Badge> : <div className="flex gap-1"><Button size="sm" variant="ghost" onClick={() => persist(decideDemoSource(demoState, source.id, "excluded"))}>排除</Button><Button size="sm" variant="outline" onClick={() => persist(decideDemoSource(demoState, source.id, "accepted"))}>保留</Button></div>}</div></article>; })}</CardContent></Card>
      </div>
      {error && <p className="text-center text-12 text-destructive" role="alert">{error}</p>}
      <div className="flex justify-end"><Button variant="primary" disabled={!sessionId || incompleteTasks.length > 0 || submitting} onClick={() => void completeCollection()}>生成演示研究报告<ArrowRight className="h-4 w-4" aria-hidden /></Button></div>
      </div>
    </GuidedResearchStepLayout>
  );
}

function latestConfirmedOutline(session: GuidedResearchSession | null): GuidedResearchOutlineSection[] {
  const confirmedVersion = session?.outline.confirmedVersion;
  return session?.outline.versions.find((version) => version.version === confirmedVersion)?.items ?? GUIDED_RESEARCH_OUTLINE;
}

function ReportScreen({
  sessionId,
  session,
  workflow,
  onSession,
  onWorkflow,
  onNavigate,
}: {
  sessionId?: string;
  session: GuidedResearchSession | null;
  workflow: GuidedResearchWorkflowProjection | null;
  onSession: (session: GuidedResearchSession) => void;
  onWorkflow: (workflow: GuidedResearchWorkflowProjection | null) => void;
  onNavigate: (step: GuidedResearchStep, sessionId?: string) => void;
}) {
  const sessionKey = sessionId ?? "demo-report";
  const [demoState, setDemoState] = React.useState<GuidedResearchDemoState>(() => loadGuidedResearchDemoState(sessionKey));
  const [submitting, setSubmitting] = React.useState(false);
  const [exporting, setExporting] = React.useState(false);
  const [exportError, setExportError] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [completed, setCompleted] = React.useState(session?.status === "completed");
  React.useEffect(() => {
    setDemoState(loadGuidedResearchDemoState(sessionKey));
    setSubmitting(false);
    setError(null);
    setCompleted(session?.status === "completed");
  }, [sessionKey, session?.status]);
  const finishReport = async () => {
    if (!sessionId || completed || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const title = `${session?.brief.topic ?? GUIDED_RESEARCH_BRIEF.topic}研究报告`;
      const graphVersion = workflowGraphVersion(workflow);
      const nextSession = graphVersion === null
        ? await completeGuidedResearchSession(sessionId)
        : await executeGuidedResearchNodeCommand(sessionId, {
          node: "report",
          action: "complete",
          requestId: requestId("report-complete"),
          expectedGraphVersion: graphVersion,
          nodeState: { title, revisionInstruction: demoState.reportSummary },
        }).then(async (projection) => {
          onWorkflow(projection);
          return getGuidedResearchSession(sessionId);
        });
      onSession(nextSession);
      setCompleted(true);
    } catch {
      setError("完成研究失败，请重试。");
    } finally {
      setSubmitting(false);
    }
  };
  const outline = latestConfirmedOutline(session);
  const acceptedCitations = GUIDED_REPORT_CITATIONS.filter(
    (citation) => demoState.sourceDecisions[citation.id] === "accepted",
  );
  const title = `${session?.brief.topic ?? GUIDED_RESEARCH_BRIEF.topic}研究报告`;
  const exportReport = async (format: "pdf" | "word") => {
    if (exporting) return;
    setExporting(true);
    setExportError(null);
    try {
      await exportGuidedResearchReport({ title, sections: outline, summary: demoState.reportSummary, citations: acceptedCitations }, format);
    } catch {
      setExportError("导出失败，请重试。PDF 需在打印窗口中选择另存为 PDF。");
    } finally {
      setExporting(false);
    }
  };
  return (
    <GuidedResearchStepLayout
      wideMain
      assistant={
        <GuidedResearchSkillAssistant
          step="report"
          progressLabel={progressLabel("report")}
          sessionKey={`${sessionId ?? "pending"}:report`}
          snapshot={{ step: "report", value: { reportSummary: demoState.reportSummary } }}
          onSnapshotChange={(next) => {
            if (next.step === "report") setDemoState((current) => ({ ...current, ...next.value }));
          }}
        />
      }
    >
      <div className="flex min-w-0 flex-col gap-4" data-density="compact-report">
      <PageHeading eyebrow="Step 5 · Final report" title={completed ? "研究已完成" : "演示研究报告"} description="报告按确认过的大纲生成，关键判断可追溯到演示引用。" action={<div className="flex flex-wrap gap-2"><Button variant="outline" disabled={exporting} onClick={() => { void exportReport("pdf"); }} data-testid="research-report-export-pdf"><Download className="h-4 w-4" aria-hidden />导出 PDF（打印）</Button><Button variant="outline" disabled={exporting} onClick={() => { void exportReport("word"); }} data-testid="research-report-export-word"><FileText className="h-4 w-4" aria-hidden />导出 Word</Button><Button variant="outline" onClick={() => onNavigate("search", sessionId)}>返回资料研究</Button><Button variant="outline" onClick={() => onNavigate("home", sessionId)}>返回研究首页</Button></div>} />
      {exportError && <p role="alert" className="text-12 text-destructive">{exportError}</p>}
      <p className="rounded-md border border-warning/30 bg-warning/5 p-3 text-12 text-warning-foreground">演示报告，不作为真实研究结论</p>
      <div className="space-y-4" data-testid="research-report" data-layout="full-width-report">
        <Card className="h-fit">
          <CardHeader className="pb-2"><CardTitle className="text-13">目录</CardTitle></CardHeader>
          <CardContent className="flex flex-wrap gap-2">{outline.map((item, index) => <a key={item.id} href={`#report-${index}`} className="rounded-md border border-border px-3 py-2 text-11 text-muted-foreground transition-colors hover:bg-muted hover:text-background-foreground">{index + 1}. {item.title}</a>)}</CardContent>
        </Card>
        <div className="grid min-w-0 gap-4 2xl:grid-cols-[minmax(0,1fr)_18rem]">
          <article className="min-w-0 space-y-6 rounded-lg border border-border bg-card p-6">
            <header className="space-y-3 border-b border-border pb-5"><Badge tone={completed ? "primary" : "warning"}>{completed ? "研究已完成" : "待完成"}</Badge><h2 className="text-24 font-semibold leading-tight">{title}</h2><div className="flex flex-wrap gap-3 text-10 text-muted-foreground"><span>演示报告</span><span>{session?.sourceCount ?? 0} 个已记录来源</span></div></header>
            {outline.map((section, index) => <ReportSection key={section.id} id={`report-${index}`} title={section.title}><p>{index === 0 ? `本演示报告围绕“${session?.brief.goal ?? GUIDED_RESEARCH_BRIEF.goal}”整理了固定演示资料与结论结构。` : "此章节基于确认后的报告大纲保留为演示内容，不代表真实检索或研究判断。"}</p>{index === 0 && <div className="rounded-md border-l-4 border-primary bg-accent p-4"><p className="text-12 font-semibold">演示摘要</p><p className="mt-1 text-12 leading-relaxed">{demoState.reportSummary || "演示摘要会根据资料研究阶段已保留的来源生成。"}</p></div>}</ReportSection>)}
          </article>
          <Card className="h-fit"><CardHeader><CardTitle className="text-13">来源与引用</CardTitle></CardHeader><CardContent className="space-y-3">{acceptedCitations.length === 0 ? <p className="text-11 text-muted-foreground">没有已保留的演示来源</p> : acceptedCitations.map((citation, index) => <div key={citation.id} className="rounded-md border border-border p-3" data-testid={`research-citation-${citation.id}`}><div className="flex gap-2"><span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-muted text-10">{index + 1}</span><div className="min-w-0"><p className="text-10 font-medium leading-relaxed">{citation.label}</p><p className="mt-1 break-all text-10 text-primary">{citation.url}</p></div></div></div>)}</CardContent></Card>
        </div>
      </div>
      {error && <p className="text-center text-12 text-destructive" role="alert">{error}</p>}
      {!completed && <div className="flex justify-end"><Button variant="primary" disabled={!sessionId || submitting} onClick={() => void finishReport()}>完成研究<BookOpen className="h-4 w-4" aria-hidden /></Button></div>}
      </div>
    </GuidedResearchStepLayout>
  );
}

function ReportSection({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return <section id={id} className="space-y-3"><h3 className="text-17 font-semibold">{title}</h3><div className="space-y-3 text-13 leading-7 text-background-foreground">{children}</div></section>;
}
