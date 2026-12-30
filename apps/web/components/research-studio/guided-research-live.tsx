"use client";
import { ReportChangePreview, ResearchViewLinks } from "./research-reading";
import { ResearchLiveNotes } from "./research-live-notes";
import { ResearchScopeEditor } from "./research-brief-scope";
import { ResearchMethod, ResearchReview, ResearchDelivery } from "./guided-research-review";
import { useBrowserTitle } from "@/components/system/browser-title";
import { CreditFailureDetails } from "@/components/billing/credit-consumption-notice";
import { agentRunCreditFailure, creditGuidance } from "@/lib/credit-guidance";
import { isUnstartedResearch } from "@/lib/guided-research-bootstrap";
import { useI18n } from "@/lib/i18n/provider";
import type { MessageKey } from "@/lib/i18n/messages";
import { ResearchReportFileActions } from "@/components/report-files/research-report-file-actions";
import { guidedResearchHeading } from "@/lib/guided-research-heading";
import { ResearchRuntimeHydrationError } from "@/lib/guided-research-hydration";
import { GuidedResearchExecutionTimeline } from "./guided-research-execution-timeline";
import * as React from "react";
import { ApiError } from "@/lib/api-client";
import { readResearchMemory, writeResearchMemory, getResearchMemoryScope, readResearchOnce, forgetResearchMemory } from "@/lib/guided-research-memory";
import { research as C } from "@repo/contracts";
import { ResearchPaper, type PaperView } from "./research-paper";
import { ResearchRunSummary } from "./guided-research-runtime-progress";
import { Globe2, ChevronDown, ArrowUpRight, FilePenLine, ListTree } from "lucide-react";
import { WorkflowActionButton as Button, WorkflowActionBar } from "./research-workflow-actions";
import { Textarea } from "@/components/ui/textarea";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { GuidedResearchConversation } from "./guided-research-conversation";
import { ResearchLoading, researchSteps as steps } from "./guided-research-presentation";
import { researchReferenceUrl, researchReportDocument, researchReportStamp } from "@/lib/research-report-document";
import { ResearchReportArticle } from "./research-prototype-report";
import { GuidedResearchEvidenceWarning, GuidedResearchReportHistory } from "./guided-research-report-history";
import { GuidedResearchQualityDraft } from "./guided-research-quality-draft";
import { GuidedResearchReportPreview } from "./guided-research-report-preview";
import { researchReportPreview } from "@/lib/research-report-preview";
import { ResearchDesignPreview } from "./guided-research-design-editor";

import { GuidedResearchStepLayout } from "./guided-research-step-layout";
import { GuidedResearchMarkdownWorkspace } from "./guided-research-markdown-workspace";
import { GuidedResearchSixStepShell } from "./guided-research-six-step-shell";
import { withProjectId } from "@/components/project/project-links";
import { guidedResearchRoute } from "@/lib/guided-research-routes";
import { GuidedResearchEntryPanel, ResearchBriefField } from "./guided-research-entry-panel";
import { ResearchChaptersWorkspace } from "./research-chapters-workspace";
import { GuidedResearchPlanPanel, ResearchPlanLoading, ResearchPlanRecovery } from "./guided-research-plan-panel";
import { CitationNavigation, useCitationNavigation } from "./research-citation-navigation";
import { browsableSources, GuidedResearchSourceWorkspace } from "./guided-research-source-workspace";
import { ReportHandoff } from "./report-handoff";
import { GuidedResearchReportWorkspace } from "./guided-research-report-workspace";
import { ResearchReportMenu, ResearchReportPlan } from "./research-report-menu";
import { parseGuidedResearchMarkdown, serializeGuidedResearchMarkdown } from "@/lib/guided-research-markdown";
import { GuidedResearchPlanEditor } from "./guided-research-plan-editor";
import { canonicalResearchStage, toGuidedResearchVisualStage, type GuidedResearchVisualStage } from "@/lib/guided-research-six-step";
import { getResearchRuntime, getResearchRuntimeProgress, mergeResearchProgress, executeResearchRuntime, isLocalOrGuestResearchSessionId, type GuidedResearchRuntime as Runtime, type GuidedResearchRuntimeCommand as Command, type GuidedResearchRuntimeDraft as Draft } from "@/lib/research-guest-runtime";

function canBootstrapResearchPlan(next: Runtime): boolean {
  if (isUnstartedResearch(next)) return true;
  // workspacex-core local SQLite seeds `grs-*` sessions with `generatedNodes: ["brief"]` before plan generation.
  return (
    next.sessionId.startsWith("grs-") &&
    next.version <= 1 &&
    Boolean(next.sourcePolicy) &&
    next.generatedNodes.length === 1 &&
    next.generatedNodes[0] === "brief" &&
    !next.modelCalls.length &&
    !next.directions.length &&
    !next.outline.length
  );
}
function visualDestination(stage: GuidedResearchVisualStage, availableNodes: Runtime["availableNodes"], loadingNode: Runtime["currentNode"] | null): Runtime["currentNode"] {
  const screen = canonicalResearchStage(stage);
  if (loadingNode && toGuidedResearchVisualStage({ currentNode: loadingNode, availableNodes }).current === screen) return loadingNode;
  return screen === "import" ? "brief" : screen === "plan" ? availableNodes.includes("outline") ? "outline" : "directions" : availableNodes.includes("report") ? "report" : "research";
}
function newestSnapshot(incoming: Runtime, current: Runtime | null): Runtime {
  if (!current || current.sessionId !== incoming.sessionId) return incoming;
  if (current.version > incoming.version || (current.version === incoming.version && !current.busy && incoming.busy)) return current;
  if (current.version !== incoming.version) return incoming;
  if (current.revision > incoming.revision) {
    const stream = incoming.reportStream; const previous = current.reportStream;
    // Stream sequence advances independently of persisted metadata revision.
    return current.busy && incoming.busy && stream?.status === "streaming" && previous?.status === "streaming"
      && stream.requestId === previous.requestId && stream.sequence > previous.sequence
      ? { ...current, reportStream: stream } : current;
  }
  const newerControl = (current.planRevision ?? 0) > (incoming.planRevision ?? 0);
  const newerStream = current.reportStream && incoming.busy && (!incoming.reportStream || (current.reportStream.requestId === incoming.reportStream.requestId && current.reportStream.sequence > incoming.reportStream.sequence));
  if (newerStream) return (incoming.planRevision ?? 0) > (current.planRevision ?? 0)
    ? { ...current, planRevision: incoming.planRevision, controlStatus: incoming.controlStatus, activity: incoming.activity } : current;
  return newerControl ? { ...incoming, planRevision: current.planRevision, controlStatus: current.controlStatus, activity: current.activity } : incoming;
}

function draftOf(state: Runtime, node: Command["node"]): Draft | null {
  if (!state.busy && !state.errorCode && state.proposal?.version === state.version && state.proposal.draft.node === node) return state.proposal.draft;
  if (node === "brief") return { node, value: state.brief };
  if (node === "directions") return state.directions.length ? { node, value: state.directions } : null;
  if (node === "outline") return state.outline.length ? { node, value: state.outline } : null;
  if (node === "research") return { node, value: state.sources.map(({ id, decision }) => ({ id, decision: decision === "pending" ? "accepted" : decision })) };
  return state.report ? { node, value: state.report } : null;
}
function ProposalPreview({ draft }: { draft: Draft }) {
  const { t } = useI18n();
  if (draft.node === "brief") return <div className="space-y-2"><p>{draft.value.topic}</p><p>{draft.value.goal}</p><p>{[draft.value.timeRange, draft.value.region, draft.value.focus].filter(Boolean).join(" · ")}</p></div>;
  if (draft.node === "directions" || draft.node === "outline") return <ResearchDesignPreview draft={draft} />;
  if (draft.node === "report") return <p className="whitespace-pre-wrap">{draft.value.summary}</p>;
  return <p>{t("research.live.sourceProposal", { accepted: draft.value.filter((item) => item.decision === "accepted").length, excluded: draft.value.filter((item) => item.decision === "excluded").length })}</p>;
}
const errors: Record<string, MessageKey> = {
  RESEARCH_REPORT_PREPARATION_TIME_BUDGET_EXCEEDED: "research.error.RESEARCH_REPORT_PREPARATION_TIME_BUDGET_EXCEEDED",
  RESEARCH_REPORT_MODEL_TIME_BUDGET_EXCEEDED: "research.error.RESEARCH_REPORT_MODEL_TIME_BUDGET_EXCEEDED",
  RESEARCH_EVIDENCE_BUDGET_EXCEEDED: "research.error.RESEARCH_EVIDENCE_BUDGET_EXCEEDED",
  RESEARCH_REPORT_QUALITY_INSUFFICIENT: "research.error.RESEARCH_REPORT_QUALITY_INSUFFICIENT",
  RESEARCH_GRAPH_VERSION_CONFLICT: "research.error.RESEARCH_GRAPH_VERSION_CONFLICT",
  RESEARCH_REVISION_CONFLICT: "research.error.RESEARCH_REVISION_CONFLICT",
  RESEARCH_SOURCE_ACCESS_DENIED: "research.error.RESEARCH_SOURCE_ACCESS_DENIED",
  RESEARCH_WORKFLOW_PAUSED: "research.error.RESEARCH_WORKFLOW_PAUSED",
  RESEARCH_PLAN_TIME_BUDGET_EXCEEDED: "research.error.RESEARCH_PLAN_TIME_BUDGET_EXCEEDED",
  RESEARCH_WORKFLOW_UNAVAILABLE: "research.error.RESEARCH_WORKFLOW_UNAVAILABLE",
  RESEARCH_NODE_MISMATCH: "research.error.RESEARCH_NODE_MISMATCH",
  RESEARCH_IDEMPOTENCY_REPLAY_MISMATCH: "research.error.RESEARCH_IDEMPOTENCY_REPLAY_MISMATCH",
  RESEARCH_WORKFLOW_BUSY: "research.error.RESEARCH_WORKFLOW_BUSY",
  RESEARCH_SEARCH_NOT_CONFIGURED: "research.error.RESEARCH_SEARCH_NOT_CONFIGURED",
  RESEARCH_SEARCH_NO_RELEVANT_SOURCES: "research.error.RESEARCH_SEARCH_NO_RELEVANT_SOURCES",
  RESEARCH_SOURCE_RELEVANCE_INVALID: "research.error.RESEARCH_SOURCE_RELEVANCE_INVALID",
  RESEARCH_SEARCH_EMPTY: "research.error.RESEARCH_SEARCH_EMPTY",
  RESEARCH_SEARCH_REQUEST_TIMEOUT: "research.error.RESEARCH_SEARCH_REQUEST_TIMEOUT",
  RESEARCH_DOCUMENT_TIMEOUT: "research.error.RESEARCH_DOCUMENT_TIMEOUT",
  RESEARCH_SOURCE_MODEL_TIMEOUT: "research.error.RESEARCH_SOURCE_MODEL_TIMEOUT",
  RESEARCH_SEARCH_UNAVAILABLE: "research.error.RESEARCH_SEARCH_UNAVAILABLE",
  RESEARCH_SEARCH_CONTENT_EMPTY: "research.error.RESEARCH_SEARCH_CONTENT_EMPTY",
  RESEARCH_EXECUTION_INTERRUPTED: "research.error.RESEARCH_EXECUTION_INTERRUPTED",
  RESEARCH_SEARCH_TIME_BUDGET_EXCEEDED: "research.error.RESEARCH_SEARCH_TIME_BUDGET_EXCEEDED",
  RESEARCH_SEARCH_PARTIAL_FAILURE: "research.error.RESEARCH_SEARCH_PARTIAL_FAILURE",
  RESEARCH_SOURCES_REQUIRED: "research.error.RESEARCH_SOURCES_REQUIRED",
  RESEARCH_SOURCE_URL_INVALID: "research.error.RESEARCH_SOURCE_URL_INVALID",
  RESEARCH_SOURCE_NOT_FOUND: "research.error.RESEARCH_SOURCE_NOT_FOUND",
  RESEARCH_TASKS_INCOMPLETE: "research.error.RESEARCH_TASKS_INCOMPLETE",
  RESEARCH_CONTENT_REFERENCE_INVALID: "research.error.RESEARCH_CONTENT_REFERENCE_INVALID",
  RESEARCH_NODE_STATE_INVALID: "research.error.RESEARCH_NODE_STATE_INVALID",
  RESEARCH_MODEL_GENERATION_REQUIRED: "research.error.RESEARCH_MODEL_GENERATION_REQUIRED",
};
function requestError(error: unknown): MessageKey {
  if (error instanceof ResearchRuntimeHydrationError) return "research.error.hydration";
  if (error instanceof ApiError) {
    if (error.status === 401) return "research.error.auth";
    if (error.status === 403) return "research.error.forbidden";
    if (error.status === 404) return "research.error.notFound";
    if (error.reasonCode && errors[error.reasonCode]) return errors[error.reasonCode]!;
    if (error.status === 409) return "research.error.conflict";
  }
  return "research.error.network";
}
const RECOVERY_READ_TIMEOUT_MS = 10_000;
type Recovery = { draft: Draft | null; node: Command["node"]; synchronized: boolean; fromChapters?: boolean };
export function GuidedResearchLive(props: { sessionId: string; researchName?: string; onBack: () => void; onLoadRetry?: () => void; initialNode?: Command["node"]; visualStage?: GuidedResearchVisualStage }) {
  // A new credential or research gets a fresh component before it can render old data.
  return <GuidedResearchLiveSession key={JSON.stringify([getResearchMemoryScope(), props.sessionId])} {...props} />;
}
type FollowUp = { text: string; version: number; previousIds: Set<string>; retryId?: string };

function hasRecordedFollowUp(state: Runtime, turn: FollowUp) {
  return state.messages.some((item, index) => {
    if (item.node !== "report" || item.role !== "user" || item.text.trim() !== turn.text) return false;
    if (!turn.previousIds.has(item.id)) return true;
    if (item.id !== turn.retryId) return false;
    // A collaborator's unrelated question can also advance the session version.
    const reply = state.messages[index + 1];
    return reply ? reply.node === "report" && reply.role === "assistant" : Boolean(state.errorCode);
  });
}

function GuidedResearchLiveSession({ sessionId, researchName, onBack, onLoadRetry, initialNode, visualStage: routeStage }: { sessionId: string; researchName?: string; onBack: () => void; onLoadRetry?: () => void; initialNode?: Command["node"]; visualStage?: GuidedResearchVisualStage }) {
  const { t } = useI18n();
  const cacheScope = getResearchMemoryScope();
  const [composerHidden, setComposerHidden] = React.useState(false);

  const [view, changeView] = React.useState<PaperView>("output");
  const citation = useCitationNavigation(changeView);
  const setView = (next: PaperView) => { citation.clear(); changeView(next); };
  const activityTrigger = React.useRef<HTMLButtonElement>(null);
  const [activityOpen, setActivityOpen] = React.useState(true);
  const [chaptersOpen, setChaptersOpen] = React.useState(false);

  const [chapterDetailsOpen, setChapterDetailsOpen] = React.useState(routeStage === "chapters");
  const [chapterDetailsMounted, setChapterDetailsMounted] = React.useState(routeStage === "chapters");
  const cachedRuntime = readResearchMemory(sessionId, cacheScope)?.runtime;
  const initialTarget = cachedRuntime ? initialNode && cachedRuntime.availableNodes.includes(initialNode) ? initialNode : cachedRuntime.currentNode : "brief";
  const [state, setState] = React.useState<Runtime | null>(() => cachedRuntime ?? null);
  const [focusReading, setFocusReading] = React.useState(false);
  const stamp = state?.report ? researchReportStamp(state) : "";
  useBrowserTitle(state ? guidedResearchHeading(state, researchName) : researchName);
  const [node, setNode] = React.useState<Command["node"]>(initialTarget);
  const [draft, setDraft] = React.useState<Draft | null>(() => cachedRuntime ? readResearchMemory(sessionId, cacheScope)?.drafts?.[initialTarget] ?? draftOf(cachedRuntime, initialTarget) : null);
  const draftRef = React.useRef(draft); draftRef.current = draft;
  const dirtyEditor = React.useRef(false);
  const [followUp, setFollowUp] = React.useState<FollowUp>();
  const [message, setMessage] = React.useState("");
  const [reportAssistantOpen, setReportAssistantOpen] = React.useState(false);
  const [reportEditor, setReportEditor] = React.useState<"markdown" | "chapters" | null>(routeStage === "chapters" ? "chapters" : null);
  const [chaptersDirty, setChaptersDirty] = React.useState(false);
  const [chapterRestore, setChapterRestore] = React.useState<Runtime["outline"]>();
  const closeReportChapterEditor = React.useCallback(() => {
    setReportEditor(null);
    setChaptersDirty(false);
  }, []);
  const [markdownDirty, setMarkdownDirty] = React.useState(false);
  const [loadingNode, setLoadingNode] = React.useState<Command["node"] | null>(null);
  const loadingNodeRef = React.useRef(loadingNode); loadingNodeRef.current = loadingNode;
  const [browsing, setBrowsing] = React.useState(false);
  const browsingRef = React.useRef(false);
  // During topic extraction the persisted node is still brief, but the user
  // is already waiting for a plan. Keep refresh and retry on the plan route.
  const expired = Boolean(state?.leaseUntil && Date.parse(state.leaseUntil) <= Date.now());
  const activePlan = loadingNode === "outline" || Boolean(state?.executionGoal === "plan" && state.busy && !expired);
  const preparingBrief = activePlan && state?.currentNode === "brief";
  const viewedNode = browsing ? node : preparingBrief ? "outline" : loadingNode ?? node;
  const [pending, setPending] = React.useState(false);
  const asking = pending && Boolean(followUp);
  const [pendingCommand, setPendingCommand] = React.useState<Pick<Command, "node" | "action"> | null>(null);
  const [error, setError] = React.useState<MessageKey | null>(null);
  const [loadAttempt, setLoadAttempt] = React.useState(0);
  const routeValidationKey = JSON.stringify([initialNode, routeStage]);
  const [validatedRoute, setValidatedRoute] = React.useState<string | null>(null);
  const [validationRevision, revalidate] = React.useReducer((value: number) => value + 1, 0);
  const preferredNode = React.useRef(initialNode);
  const routeInput = React.useRef({ initialNode, routeStage });
  if (routeInput.current.initialNode !== initialNode || routeInput.current.routeStage !== routeStage) {
    preferredNode.current = initialNode; routeInput.current = { initialNode, routeStage };
  }
  const [recovery, setRecovery] = React.useState<Recovery | null>(null);
  React.useLayoutEffect(() => {
    // Reconcile the same way after a POST, terminal poll or reconnect. A failed
    // retry already has a bubble, so seeing the old snapshot alone is not an ACK.
    if (!followUp || pending || !state) return;
    if (state.version > followUp.version && hasRecordedFollowUp(state, followUp)) {
      setMessage(value => value.trim() === followUp.text ? "" : value);
      // Prefer the recovered outcome over the disconnected POST's network warning.
      setError(null);
      setFollowUp(undefined);
    } else if (!recovery && !state.busy) {
      setFollowUp(undefined);
    }
  }, [state, pending, recovery, followUp]);
  const recoveryRef = React.useRef<Recovery | null>(null);
  function updateRecovery(value: Recovery | null) { recoveryRef.current = value; setRecovery(value); }
  const snapshotRef = React.useRef<Runtime | null>(cachedRuntime ?? null);
  const responseEpoch = React.useRef(0);
  const commandVersion = React.useRef(0);
  const messageDraft = React.useRef<{ draft: Draft; node: Command["node"] } | null>(null);
  const topicSaveCompletion = React.useRef<((snapshot: Runtime) => void) | null>(null);
  const pollIssued = React.useRef(0);
  const pollAccepted = React.useRef(0);
  const sourceCursor = React.useRef<string | undefined>(undefined);
  const sessionGeneration = React.useRef(0);
  const [reportControlPending, setReportControlPending] = React.useState(false);
  const reportControlLock = React.useRef(false);
  const recoveryRead = React.useRef(recoverProgress);
  recoveryRead.current = recoverProgress;
  const recoveryController = React.useRef<AbortController | null>(null);
  const [, setLeaseClock] = React.useState(0);
  const streamController = React.useRef<AbortController | null>(null);
  const bootstrapStarted = React.useRef(false);
  const sessionRef = React.useRef(sessionId);
  sessionRef.current = sessionId;
  const nodeRef = React.useRef(node);
  nodeRef.current = node;
  React.useEffect(() => {
    if (!state) return;
    const stage = toGuidedResearchVisualStage({ currentNode: viewedNode, availableNodes: state.availableNodes }).current;
    const path = withProjectId(guidedResearchRoute(sessionId, stage), new URLSearchParams(window.location.search).get("projectId"));
    if (window.location.pathname !== guidedResearchRoute(sessionId, stage)) window.history.replaceState(window.history.state, "", path);
  }, [viewedNode, loadingNode, browsing, chaptersOpen, sessionId, state]);
  // Rejoining a running plan must follow its terminal snapshot. A brief-only
  // checkpoint cannot yet resolve an outline through availableNodes.
  const followActivePlan = (stage: GuidedResearchVisualStage) => {
    const snapshot = snapshotRef.current;
    if (!snapshot || !activePlan || canonicalResearchStage(stage) !== "plan") return false;
    browsingRef.current = false; setBrowsing(false);
    preferredNode.current = undefined; setChaptersOpen(false);
    nodeRef.current = snapshot.currentNode; setNode(snapshot.currentNode);
    setDraft(draftOf(snapshot, snapshot.currentNode)); setError(null);
    return true;
  };
  const restoreVisualRoute = (stage: GuidedResearchVisualStage) => {
    if (followActivePlan(stage)) return;
    const snapshot = snapshotRef.current;
    const target = visualDestination(stage, snapshot?.availableNodes ?? [], loadingNode);
    if (!snapshot || !(snapshot.availableNodes.includes(target) || target === loadingNode || stage === "chapters" && snapshot.availableNodes.includes("research"))) return;
    browsingRef.current = true; setBrowsing(true);
    setChaptersOpen(false);
    rememberDraft(); preferredNode.current = target; revalidate(); setNode(target); setDraft(readResearchMemory(sessionId, cacheScope)?.drafts?.[target] ?? draftOf(snapshot, target)); setError(null);
  };
  dirtyEditor.current = chaptersDirty || markdownDirty;
  const rememberDraft = React.useCallback(() => {
    const snapshot = snapshotRef.current;
    const value = draftRef.current;
    if (!snapshot || !value) return;
    const memory = readResearchMemory(sessionId, cacheScope);
    const drafts = { ...memory?.drafts };
    if (JSON.stringify(value) !== JSON.stringify(draftOf(snapshot, value.node))) drafts[value.node] = value;
    else delete drafts[value.node];
    writeResearchMemory(sessionId, { drafts }, cacheScope);
  }, [sessionId, cacheScope]);
  React.useEffect(() => { rememberDraft(); }, [draft, rememberDraft]);
  React.useEffect(() => {
    let active = true;
    setValidatedRoute(null);
    const epoch = responseEpoch.current;
    const baseline = snapshotRef.current;
    const cached = loadAttempt === 0 ? baseline ?? readResearchMemory(sessionId, cacheScope)?.runtime : undefined;
    const targetOf = (next: Runtime) => {
      const requested = preferredNode.current;
      const startingPlan = (requested === "directions" || requested === "outline") && canBootstrapResearchPlan(next) && !next.legacyCheckpoint && !next.errorCode;
      const executing = !baseline && next.busy && (!next.leaseUntil || Date.parse(next.leaseUntil) > Date.now());
      return executing ? next.currentNode : startingPlan ? "outline" : requested && (next.availableNodes.includes(requested) || requested === loadingNodeRef.current) ? requested : next.currentNode;
    };
    if (cached) {
      rememberDraft();
      const target = targetOf(cached);
      nodeRef.current = target; setNode(target);
      setDraft(readResearchMemory(sessionId, cacheScope)?.drafts?.[target] ?? draftOf(cached, target));
    }
    const read = () => cached
      ? getResearchRuntimeProgress(sessionId, cached.reportStream, undefined, cached).then((update) => mergeResearchProgress(cached, update))
      : getResearchRuntime(sessionId);
    // Include the baseline in the key: a patch is meaningful only for that snapshot.
    void readResearchOnce(sessionId, "runtime", cacheScope, read, cached).then((received) => {
      if (!active || epoch !== responseEpoch.current || getResearchMemoryScope() !== cacheScope) return;
      setValidatedRoute(routeValidationKey);
      const current = snapshotRef.current;
      const next = newestSnapshot(received, current);
      const target = targetOf(next);
      const local = draftRef.current;
      const dirty = dirtyEditor.current || Boolean(local && current && JSON.stringify(local) !== JSON.stringify(draftOf(current, local.node)));
      snapshotRef.current = next; setState(next);
      writeResearchMemory(sessionId, { runtime: next }, cacheScope);
      // A cached plan can finish before the first poll. Follow the validated
      // checkpoint unless the user has navigated away or started an edit.
      if (!baseline || (baseline.busy && baseline.executionGoal === "plan" && !browsingRef.current && !dirty)) {
        nodeRef.current = target; setNode(target);
      }
      if (!dirty) setDraft(readResearchMemory(sessionId, cacheScope)?.drafts?.[nodeRef.current] ?? draftOf(next, nodeRef.current));
      setError(null);
    }).catch((cause: unknown) => {
      if (!active || epoch !== responseEpoch.current || getResearchMemoryScope() !== cacheScope) return;
      if (cause instanceof ApiError && [401, 403, 404].includes(cause.status)) {
        responseEpoch.current += 1; sessionGeneration.current += 1;
        streamController.current?.abort(); recoveryController.current?.abort();
        forgetResearchMemory(sessionId, cacheScope);
        snapshotRef.current = null; setState(null); setDraft(null); setPending(false); setLoadingNode(null); updateRecovery(null);
      }
      setError(requestError(cause));
    });
    return () => { active = false; };
  }, [sessionId, initialNode, routeStage, loadAttempt, cacheScope, validationRevision, rememberDraft, routeValidationKey]);
  React.useEffect(() => () => {
    sessionGeneration.current += 1;
    streamController.current?.abort(); recoveryController.current?.abort();
  }, []);
  React.useEffect(() => {
    if (state?.sessionId === sessionId && snapshotRef.current === state) writeResearchMemory(sessionId, { runtime: state }, cacheScope);
  }, [state, sessionId, cacheScope]);
  // The clock tick makes lease expiry observable even when every poll fails.
  React.useEffect(() => {
    if (!state?.busy || !state.leaseUntil) return;
    let timer: number;
    const deadline = Date.parse(state.leaseUntil);
    // A successful read of an already expired lease permits the existing retry claim.
    if (!Number.isFinite(deadline) || deadline <= Date.now()) return;
    const checkLease = () => {
      const remaining = deadline - Date.now();
      if (remaining > 0) { timer = window.setTimeout(checkLease, Math.min(remaining, 2_147_483_647)); return; }
      setLeaseClock((clock) => clock + 1);
      updateRecovery({ draft: null, node: nodeRef.current, ...recoveryRef.current, synchronized: false });
      void recoveryRead.current(sessionId);
    };
    timer = window.setTimeout(checkLease, Math.max(0, Math.min(deadline - Date.now(), 2_147_483_647)));
    return () => window.clearTimeout(timer);
  }, [state?.busy, state?.leaseUntil, sessionId]);
  React.useEffect(() => {
    if ((!pending && !state?.busy) || (!state?.busy && (state?.version ?? -1) >= commandVersion.current && pending)) return;
    let active = true;
    const minimumVersion = pending ? commandVersion.current : 0;
    let inFlight: AbortController | null = null;
    const timer = window.setInterval(() => {
      if (inFlight) return;
      const controller = new AbortController();
      inFlight = controller;
      const timeout = window.setTimeout(() => controller.abort(), RECOVERY_READ_TIMEOUT_MS);
      const epoch = responseEpoch.current; const ticket = ++pollIssued.current;
      const baseline = snapshotRef.current;
      let incomingSourceCursor = sourceCursor.current;
      const read = baseline
        ? getResearchRuntimeProgress(sessionId, baseline.reportStream, sourceCursor.current, baseline, controller.signal).then(async (update) => {
          if ("research" in update && update.research) incomingSourceCursor = update.research.cursor;
          // The patch describes changes relative to this request, not a newer SSE snapshot.
          return mergeResearchProgress(baseline, update);
        }) : getResearchRuntime(sessionId, controller.signal);
      read.then((next) => {
        const current = snapshotRef.current;
        if (!active || epoch !== responseEpoch.current || ticket < pollAccepted.current || next.version < minimumVersion || (current && (next.version < current.version || (next.version === current.version && !current.busy && next.busy)))) return;
        const accepted = newestSnapshot(next, current);
        if (accepted === current) return;
        next = accepted;
        const localDraft = draftRef.current;
        const retainEdit = dirtyEditor.current || Boolean(localDraft && current && JSON.stringify(localDraft) !== JSON.stringify(draftOf(current, localDraft.node)));
        pollAccepted.current = ticket; snapshotRef.current = next;
        sourceCursor.current = incomingSourceCursor;
        setState(next);
        // A failed recovery GET can be followed by a successful progress read.
        // Permit manual continuation without replaying a potentially billable command.
        if (recoveryRef.current && next.busy && next.leaseUntil && Date.parse(next.leaseUntil) <= Date.now()
            && !recoveryRef.current.draft && !messageDraft.current && !topicSaveCompletion.current) {
          recoveryController.current?.abort();
          if (pending) {
            sessionGeneration.current += 1;
            streamController.current?.abort();
            streamController.current = null;
            setPending(false);
            setLoadingNode(null);
          }
          updateRecovery(null);
        }
        if (!next.busy && recoveryRef.current) {
          recoveryController.current?.abort();
          const retained = recoveryRef.current;
          updateRecovery(retained.draft ? { ...retained, synchronized: true } : null);
          setPending(false); setLoadingNode(null);
          if (next.errorCode) setError(errors[next.errorCode] ?? "research.error.processing");
        }
        if (!next.busy && pending) {
          // Durable terminal state wins even when the POST connection never closes.
          if (topicSaveCompletion.current) { topicSaveCompletion.current(next); topicSaveCompletion.current = null; }
          else sessionGeneration.current += 1;
          streamController.current?.abort(); streamController.current = null;
          setPending(false); setLoadingNode(null);
          // Terminal progress can confirm success before the full message list arrives.
          if (followUp && !next.errorCode) setMessage(value => value.trim() === followUp.text ? "" : value);
          if (next.errorCode) {
            setError(errors[next.errorCode] ?? "research.error.processing");
            if (messageDraft.current) {
              const saved = messageDraft.current;
              updateRecovery({ ...saved, synchronized: true });
              if (!browsingRef.current) { setNode(saved.node); setDraft(saved.draft); }
              else setDraft(draftOf(next, nodeRef.current));
            }
          }
          messageDraft.current = null;
        }
        if (!recoveryRef.current) {
          // A restored server-owned command can advance after this page mounts.
          // Follow that operation, while leaving idle historical browsing alone.
          const savedChapters = pending && pendingCommand?.action === "save_chapters" && !next.busy && !next.errorCode;
          if (savedChapters) closeReportChapterEditor();
          // The first poll may already carry the terminal plan, before the
          // command stream has delivered even its first busy snapshot.
          const planSettled = !browsingRef.current && pending && loadingNodeRef.current === "outline" && !next.busy;
          const followExecution = !browsingRef.current && current?.busy && (!pending || !next.busy);
          const target = savedChapters || planSettled || followExecution ? next.currentNode : nodeRef.current;
          if (target !== nodeRef.current) { nodeRef.current = target; setNode(target); }
          if (savedChapters || (planSettled && !next.errorCode) || !retainEdit) setDraft(draftOf(next, target));
        }
      }).catch(() => { /* Retry this read without replaying the command. */ }).finally(() => { window.clearTimeout(timeout); inFlight = null; });
    }, expired && !recovery ? RECOVERY_READ_TIMEOUT_MS : 2000);
    return () => { active = false; inFlight?.abort(); window.clearInterval(timer); };
  }, [pending, pendingCommand?.action, closeReportChapterEditor, followUp, state?.busy, state?.version, expired, recovery, sessionId]);
  const processing = pending || Boolean(state?.busy && !expired);
  const busy = processing || Boolean(recovery);
  React.useEffect(() => {
    // Only a newly created session on the confirmed destination can bootstrap.
    // Persisted busy/failed sessions are restored, never replayed on refresh.
    if (validatedRoute !== routeValidationKey || !state || bootstrapStarted.current || !["directions", "outline"].includes(initialNode ?? "") || !canBootstrapResearchPlan(state) || state.currentNode !== "brief" || state.busy || state.errorCode || state.legacyCheckpoint) return;
    bootstrapStarted.current = true;
    void run("prepare_plan", { node: "brief", draft: { node: "brief", value: state.brief } });
  });
  async function steerReport(action: "pause" | "resume") {
    const baseline = snapshotRef.current;
    if (!baseline || reportControlLock.current) return false;
    reportControlLock.current = true; setReportControlPending(true);
    const generation = sessionGeneration.current;
    try {
      const received = await executeResearchRuntime({ sessionId, node: baseline.currentNode === "research" ? "research" : "report", action,
        requestId: crypto.randomUUID(), expectedVersion: baseline.version,
        expectedRevision: baseline.planRevision ?? 0, idempotencyKey: crypto.randomUUID() });
      if (sessionRef.current !== sessionId || sessionGeneration.current !== generation) return false;
      const current = snapshotRef.current;
      if (!current || current.version !== received.version) return false;
      const next = (current.planRevision ?? 0) > (received.planRevision ?? 0) ? current : {
        ...current, planRevision: received.planRevision, controlStatus: received.controlStatus, activity: received.activity,
      };
      snapshotRef.current = next; setState(next); setError(null);
      return next.controlStatus === (action === "pause" ? "paused" : "running");
    } catch (cause) { if (sessionRef.current === sessionId) setError(requestError(cause)); return false; }
    finally { reportControlLock.current = false; setReportControlPending(false); }
  }
  async function run(action: Command["action"], extra: Partial<Command> = {}) {
    const state = snapshotRef.current;
    if (!state || busy || (action === "message" && streamController.current && !streamController.current.signal.aborted)) return;
    browsingRef.current = false; setBrowsing(false);
    const generation = sessionGeneration.current;
    const isCurrent = () => sessionRef.current === sessionId && sessionGeneration.current === generation;
    const approvedAction = action === "apply" ? state.proposal?.action : action;
    const requestNode = extra.node ?? node;
    setFollowUp(action === "message" && requestNode === "report" && extra.message
      ? { text: extra.message, version: state.version, previousIds: new Set(state.messages.map(item => item.id)),
          retryId: C.reportFollowUpRetryId(state, extra.message) } : undefined);
    setPendingCommand({ node: requestNode, action });
    const following = action === "prepare_plan" || (action === "retry" && state.executionGoal === "plan") ? "outline" : action === "generate_report" && requestNode === "outline" ? "research" : (approvedAction === "confirm" || approvedAction === "complete") && requestNode !== "report" ? steps[steps.indexOf(requestNode) + 1] : undefined;
    const recoveryState = state;
    const submittedDraft = extra.draft ?? draft;
    // A saved report is already durable. Only an unsaved edit needs draft recovery.
    const recoveryDraft = action === "message" && state.completed && requestNode === "report"
      && submittedDraft?.node === "report" && JSON.stringify(submittedDraft.value) === JSON.stringify(state.report)
      ? null : submittedDraft;
    messageDraft.current = action === "message" && recoveryDraft ? { draft: recoveryDraft, node: requestNode } : null;
    if (following) { setLoadingNode(following); setChaptersOpen(false); }
    else if (["generate", "start", "retry"].includes(approvedAction ?? action)
      || (action === "generate_report" && requestNode === "report")) setLoadingNode(requestNode);
    responseEpoch.current += 1; commandVersion.current = state.version + 1; setPending(true); setError(null);
    try {
      const input = { sessionId, node: requestNode, action, requestId: crypto.randomUUID(), expectedVersion: state.version, ...extra };
      const streamsCommand = action === "prepare_plan" || action === "generate_report" || (action === "retry" && Boolean(state.executionGoal)) || following === "outline" || following === "report" || (requestNode === "report" && (approvedAction === "generate" || approvedAction === "retry" || action === "message"));
      const controller = streamsCommand ? new AbortController() : null;
      streamController.current = controller;
      const received = streamsCommand ? await executeResearchRuntime(input, (event) => {
        if (!isCurrent()) return;
        const current = snapshotRef.current;
        if (event.type === "progress") {
          if (!current || event.state.version < input.expectedVersion + 1) return;
          const next = mergeResearchProgress(current, event.state);
          snapshotRef.current = next; setState(next);
        } else if (event.type === "snapshot") {
          if (event.state.sessionId !== sessionId || event.state.version < input.expectedVersion + 1) return;
          if (following === "outline" && current && event.state.version === current.version && event.state.revision < current.revision) return;
          const next = newestSnapshot(event.state, current);
          responseEpoch.current += 1;
          snapshotRef.current = next; setState(next);
          // The server identifies actual generation; ordinary chat proposals keep
          // their editor visible. Retain the draft separately for failure recovery.
          if (action === "message" && next.busy && next.reportStream?.requestId === input.requestId && next.reportStream.status === "streaming") setLoadingNode("report");
        } else if (event.type === "report_reset") {
          if (!current || event.sessionId !== sessionId || event.requestId !== input.requestId || current.version !== event.version) return;
          if (current.reportStream?.requestId === event.requestId && current.reportStream.sequence > event.sequence) return;
          // Reset only text on the latest UI snapshot; polling may already have
          // newer sources/plan/task metadata than the stream reader's baseline.
          const next = { ...current, reportStream: { requestId: event.requestId, sequence: event.sequence, text: "", status: event.status } };
          snapshotRef.current = next; setState(next);
        } else if (event.type === "report_delta") {
          if (!current || event.sessionId !== sessionId || event.requestId !== input.requestId || event.version !== input.expectedVersion + 1 || current.version !== event.version || !current.busy) return;
          const previous = current.reportStream;
          if (!previous || previous.requestId !== event.requestId || event.sequence !== previous.sequence + 1) return;
          const next = { ...current, reportStream: { ...previous, sequence: event.sequence, text: previous.text + event.delta } };
          snapshotRef.current = next; setState(next);
        }
      }, controller!.signal, recoveryState) : await executeResearchRuntime(input, undefined, undefined, recoveryState);
      if (!isCurrent()) return;
      // Confirmation and following generation share a durable server request.
      // Never dispatch a second command from a response or a recovered snapshot.
      const next = newestSnapshot(received, snapshotRef.current);
      responseEpoch.current += 1; snapshotRef.current = next;
      setState(next);
      const target = action === "save_chapters" ? (next.errorCode ? nodeRef.current : next.currentNode) : browsingRef.current ? nodeRef.current : next !== received || action === "prepare_plan" || action === "generate_report" || action === "confirm" || action === "complete" || action === "apply" || action === "retry" && Boolean(state.executionGoal) ? next.currentNode : requestNode;
      setNode(target); setDraft(draftOf(next, target));
      if (action === "save_chapters" && !next.errorCode) closeReportChapterEditor();
      if (!browsingRef.current && !next.errorCode && requestNode === "outline" && target === "outline") setChaptersOpen(false);
      if (next.errorCode) {
        const fallback = action === "save" && requestNode === "report" ? "research.markdown.reportNotSaved" : "research.error.processing";
        setError(errors[next.errorCode] ?? fallback);
      }
      if (action === "message" && next.errorCode && recoveryDraft) {
        if (!browsingRef.current) { setNode(requestNode); setDraft(recoveryDraft); }
        updateRecovery({ draft: recoveryDraft, node: requestNode, synchronized: true });
      }
      if (action === "message") {
        const recorded = requestNode !== "report" && next.messages.some(item => item.role === "user" && item.text.trim() === extra.message
          && !state.messages.some(previous => previous.id === item.id));
        if (!next.errorCode || recorded) setMessage(current => current.trim() === extra.message ? "" : current);
      }
      return !next.errorCode;
    } catch (cause) {
      if (!isCurrent()) return;
      // Capture the submitted editor before a recovery read or polling can replace it.
      const localDraft = recoveryDraft && (action === "message" || JSON.stringify(recoveryDraft) !== JSON.stringify(draftOf(recoveryState, requestNode))) ? recoveryDraft : null;
      if (cause instanceof ResearchRuntimeHydrationError && cause.snapshot.sessionId === sessionId) {
        const acknowledged = newestSnapshot(cause.snapshot, snapshotRef.current);
        responseEpoch.current += 1; snapshotRef.current = acknowledged; setState(acknowledged);
        if (!localDraft && !browsingRef.current) setDraft(draftOf(acknowledged, requestNode));
      }
      if (!browsingRef.current && action !== "save_chapters") setNode(requestNode);
      updateRecovery({ draft: localDraft, node: requestNode, synchronized: false, fromChapters: action === "save_chapters" });
      if (localDraft && !browsingRef.current && action !== "save_chapters") setDraft(localDraft);
      setError(requestError(cause));
      setPending(false); setLoadingNode(null);
      await recoverProgress(sessionId);
    } finally { if (isCurrent()) { messageDraft.current = null; streamController.current = null; setPending(false); setLoadingNode(null); } }
  }
  async function recoverProgress(targetSession: string) {
    const generation = sessionGeneration.current;
    recoveryController.current?.abort();
    const controller = new AbortController(); recoveryController.current = controller;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const timeout = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => { controller.abort(); reject(new Error("Research recovery read timed out")); }, RECOVERY_READ_TIMEOUT_MS);
        controller.signal.addEventListener("abort", () => reject(new Error("Research recovery read cancelled")), { once: true });
      });
      const received = await Promise.race([getResearchRuntime(targetSession, controller.signal), timeout]);
      if (controller.signal.aborted) return;
      if (received.leaseUntil !== null && !Number.isFinite(Date.parse(received.leaseUntil))) throw new Error("Invalid research execution lease");
      if (sessionRef.current !== targetSession || generation !== sessionGeneration.current) return;
      const latest = newestSnapshot(received, snapshotRef.current);
      responseEpoch.current += 1; snapshotRef.current = latest; setState(latest);
      // Only this command's confirmed interruption supersedes a generic stream error.
      if (latest === received && latest.sessionId === targetSession && latest.version === commandVersion.current &&
          !latest.busy && latest.errorCode === "RESEARCH_EXECUTION_INTERRUPTED") {
        setError(current => current === "research.error.network" || current === "research.error.RESEARCH_WORKFLOW_UNAVAILABLE" ? null : current);
      }
      // The POST may never close after a worker disappears. Detach its observer
      // only after the server confirms expiry for the version we started.
      if (pending && latest.version >= commandVersion.current && latest === received &&
          (!latest.busy || (latest.leaseUntil && Date.parse(latest.leaseUntil) <= Date.now())) &&
          !messageDraft.current && !topicSaveCompletion.current) {
        sessionGeneration.current += 1;
        streamController.current?.abort();
        streamController.current = null;
        setPending(false);
        setLoadingNode(null);
      }
      const previous = recoveryRef.current;
      if (previous?.draft) updateRecovery({ ...previous, synchronized: true });
      else if (previous && latest.busy && (!latest.leaseUntil || Date.parse(latest.leaseUntil) > Date.now())) {
        updateRecovery({ ...previous, synchronized: true });
      } else if (previous) {
        // There is no competing local edit to resolve. Restore the saved step
        // directly without another confirmation or replaying the failed command.
        const target = browsingRef.current ? nodeRef.current : latest.currentNode;
        setNode(target); setDraft(draftOf(latest, target)); updateRecovery(null);
      }
    } catch { /* Keep the editor and the explicit recovery action until a read succeeds. */ }
    finally {
      clearTimeout(timer);
      if (recoveryController.current === controller) recoveryController.current = null;
    }
  }
  function finishRecovery(keepLocal: boolean) {
    if (!state || !recovery?.synchronized || processing) return;
    // Chapter changes are submitted as an outline, but belong to the report editor.
    if (recovery.fromChapters && keepLocal && recovery.draft?.node === "outline" && state.availableNodes.includes("research")) {
      const report = Boolean(state.report && state.availableNodes.includes("report"));
      const target = report ? "report" : "research";
      setNode(target); setDraft(draftOf(state, target));
      setView("output"); setActivityOpen(true);
      setReportEditor(report ? "chapters" : null);
      setChapterDetailsMounted(!report); setChapterDetailsOpen(!report);
      setChapterRestore(recovery.draft.value);
      updateRecovery(null); setError(null);
      return;
    }
    const target = keepLocal ? recovery.node : state.currentNode;
    if (!state.availableNodes.includes(target)) return;
    if (recovery.fromChapters) {
      closeReportChapterEditor();
      setChapterDetailsMounted(false);
      setChapterDetailsOpen(false);
    }
    setNode(target); setDraft(keepLocal ? recovery.draft : draftOf(state, target));
    updateRecovery(null); setError(null);
  }
  function navigate(next: Command["node"]) { if (state) {
    // The shell asks for confirmation before abandoning an edited step.
    // An explicit discard must not resurrect that draft on the way back.
    const memory = readResearchMemory(sessionId, cacheScope);
    const drafts = { ...memory?.drafts }; delete drafts[node];
    setMessage("");
    setReportEditor(null);
    writeResearchMemory(sessionId, { drafts }, cacheScope);
    browsingRef.current = true; setBrowsing(true); preferredNode.current = next; revalidate(); setNode(next); setDraft(readResearchMemory(sessionId, cacheScope)?.drafts?.[next] ?? draftOf(state, next)); setError(null); } }
  const validDraft = Boolean(draft && C.GuidedResearchRuntimeDraft.safeParse(draft).success);
  if (!state || state.sessionId !== sessionId) return <GuidedResearchSixStepShell current={routeStage ?? "import"} available={[]} onBack={onBack} onNavigate={() => undefined} main={routeStage === "plan" && !error ? <ResearchPlanLoading topic={researchName} /> : <div role="status" className="p-4">{t(error ?? "research.session.restoring")}{error && <Button variant="outline" onClick={() => { setLoadAttempt((attempt) => attempt + 1); onLoadRetry?.(); }}>{t("research.session.retryLoad")}</Button>}</div>} />;
  const latestRecoveryDraft = recovery?.synchronized ? draftOf(state, recovery.node) : null;
  const creditNotice = creditGuidance(agentRunCreditFailure(state.errorCode, state.creditFailure));
  const proposal = !state.busy && !state.errorCode && state.proposal?.version === state.version && state.proposal.draft.node === node ? state.proposal : null;
  const proposalEdited = Boolean(proposal && JSON.stringify(draft) !== JSON.stringify(proposal.draft));
  const displayReport = state.completed && proposal && state.report ? state.report : draft?.node === "report" ? draft.value : state.report;
  const researchPending = state.tasks.some((task) => task.status === "pending" || (task.status === "running" && !expired));
  const researchRunning = researchPending && state.busy && !expired && !state.errorCode && state.controlStatus !== "paused";
  const researchFailed = state.tasks.some((task) => task.status === "failed");
  const usableSources = state.sources.some((source) => source.decision !== "excluded");
  const researchBlocked = node === "research" && (researchPending || !state.tasks.length || !usableSources);
  const reportVisible = viewedNode === "research" || viewedNode === "report";
  const executingNode = preparingBrief ? "outline" : loadingNode ?? (pending ? pendingCommand?.node : null) ?? state.currentNode;
  const startingPlan = routeStage === "plan" && !bootstrapStarted.current && state.currentNode === "brief" && !state.errorCode && !state.legacyCheckpoint && isUnstartedResearch(state);
  // A legacy search retry keeps its disabled action until the server accepts it.
  const streamingReport = pendingCommand?.action === "generate_report" && state.version >= commandVersion.current;
  const waiting = startingPlan || Boolean(loadingNode || ((!pending || streamingReport) && state.busy && !expired)) && !recovery && !topicSaveCompletion.current && viewedNode === executingNode && !chaptersOpen;
  const publishedReport = reportVisible && Boolean(state.report) && !state.busy && !state.errorCode && !state.reportDraft;
  if (publishedReport && !waiting && node === "research") {
    setNode("report");
    setDraft(readResearchMemory(sessionId, cacheScope)?.drafts?.report ?? draftOf(state, "report"));
  }
  const readingReport = reportVisible && !waiting && node === "report" && Boolean(displayReport || state.reportDraft);
  const finishedReport = Boolean(state.completed && state.report && !state.reportDraft);
  const failureKey = error ?? errors[state.errorCode ?? ""] ?? "research.error.previous";
  const inlineSaveError = failureKey === "research.markdown.reportNotSaved" && markdownDirty && reportEditor === "markdown" && view === "output";
  const resumeReport = Boolean((state.errorCode && !finishedReport) || expired || state.reportDraft || state.controlStatus === "paused");
  const streamPreview = researchReportPreview(state.reportStream?.text ?? "");
  const hasRenderableReportPreview = Boolean(streamPreview.summary || streamPreview.introduction || streamPreview.conclusion || streamPreview.sections.some((section) => section.body) || state.reportCheckpoint?.chapters.some((chapter) => chapter.body));
  const showReportRecoveryActions = !waiting && !readingReport && resumeReport && !hasRenderableReportPreview;
  const reportPrimaryAction = !waiting && (node === "research"
    ? <Button variant="primary" loading={busy} disabled={busy} data-testid="research-report-primary-action" onClick={() => void (async () => { if (state.controlStatus === "paused" && !await steerReport("resume")) return; await run(state.executionGoal === "report" && resumeReport ? "retry" : "generate_report", { node: "research" }); })()}>{resumeReport ? t("research.live.continue") : t("research.live.generate")}</Button>
    : resumeReport
    ? <Button variant="primary" loading={busy} disabled={busy} data-testid="research-report-primary-action" onClick={() => void (async () => { if (state.controlStatus === "paused" && !await steerReport("resume")) return; await run("retry"); })()}>{t("research.live.continue")}</Button>
    : state.report && !state.completed
      ? <Button variant="primary" loading={busy} disabled={busy || Boolean(proposal)} data-testid="research-report-primary-action" onClick={() => void run("complete", { draft: { node: "report", value: displayReport! } })}>{t("research.live.complete")}</Button>
      : !state.report
        ? <Button variant="primary" loading={busy} disabled={busy} data-testid="research-report-primary-action" onClick={() => void run("generate_report")}>{t("research.live.generate")}</Button>
        : <span role="status" className="self-center text-sm text-muted-foreground">{t("research.node.report")}</span>);
  const reportRestartAction = reportVisible && !processing && (state.reportCheckpoint || state.report || state.reportDraft) && <Button variant="outline" disabled={busy || reportControlPending} onClick={() => void (async () => { if (state.controlStatus === "paused" && !await steerReport("resume")) return; await run("generate_report", { node: "report" }); })()}>{t("research.live.restart")}</Button>;
  const reportCommandActions = <>{reportRestartAction}{reportPrimaryAction}</>;
  const toggleReportAssistant = () => {
    setFocusReading(false);
    setComposerHidden(reportAssistantOpen);
    setReportAssistantOpen(!reportAssistantOpen);
  };
  const reportAssistantMenuAction = <DropdownMenuItem onSelect={toggleReportAssistant}>{reportAssistantOpen ? t("research.live.hideAssistant") : t("research.live.editReport")}</DropdownMenuItem>;
  const reportActions = <WorkflowActionBar placement="footer" data-testid="research-current-step-actions">{showReportRecoveryActions && <DropdownMenu><DropdownMenuTrigger asChild><Button variant="outline" aria-label={t("research.report.more")}>{t("research.report.more")}</Button></DropdownMenuTrigger><DropdownMenuContent align="end">{reportAssistantMenuAction}<DropdownMenuSeparator /><DropdownMenuItem disabled={busy} onSelect={() => void run("generate_report", { node: "report" })}>{t("research.report.regenerate")}</DropdownMenuItem></DropdownMenuContent></DropdownMenu>}{reportCommandActions}</WorkflowActionBar>;
  const reportDocument = displayReport ? researchReportDocument(displayReport, state.sources, state.outline) : null;
  const reportHeadings = reportDocument?.headings ?? C.guidedResearchReportFraming(state.brief).headings;
  const briefLimit = C.GuidedResearchBrief.shape.goal.maxLength!;
  const continueToPlan = () => void run("prepare_plan", { ...(draft ? { draft } : {}) });
  function changeGoal(goal: string) {
    if (draft?.node === "brief") setDraft({ ...draft, value: { ...draft.value, goal } });
  }
  const reportMarkdownDocument = displayReport && (reportEditor === "markdown" || markdownDirty) ? serializeGuidedResearchMarkdown({ node: "report", report: displayReport }) : null;
  const visualStage = toGuidedResearchVisualStage({ currentNode: viewedNode, availableNodes: state.availableNodes });
  if (processing) {
    const runningStage = toGuidedResearchVisualStage({ currentNode: executingNode, availableNodes: state.availableNodes }).current;
    if (!visualStage.available.includes(runningStage)) visualStage.available.push(runningStage);
  }
  const completedStages: GuidedResearchVisualStage[] = [];
  if (state.generatedNodes.includes("brief")) completedStages.push("import");
  if (state.availableNodes.includes("research")) completedStages.push("plan");
  if (!processing && !state.errorCode && state.completed && state.report) completedStages.push("report");
  const navigateVisual = (stage: GuidedResearchVisualStage, historyEntry?: "existing") => {
    const next = visualDestination(stage, state.availableNodes, loadingNode);
    if (!followActivePlan(stage)) {
      if (!state.availableNodes.includes(next) && next !== loadingNode && !(stage === "chapters" && state.availableNodes.includes("research"))) return;
      setChaptersOpen(false);
      navigate(next);
    }
    if (historyEntry !== "existing") window.history.pushState({}, "", withProjectId(guidedResearchRoute(sessionId, stage), new URLSearchParams(window.location.search).get("projectId")));
  };
  const conversation = <GuidedResearchConversation embedded compact={reportVisible} synchronizing={Boolean(recovery || pendingCommand?.action === "save" || pendingCommand?.action === "save_chapters")} finishedReport={finishedReport && node === "report"} node={node} messages={state.messages} pendingText={asking && followUp && !followUp.retryId && !hasRecordedFollowUp(state, followUp) ? followUp.text : undefined}
    failed={Boolean(state.errorCode)} message={asking ? "" : message} onMessageChange={setMessage} busy={busy} processing={asking || (processing && !reportVisible)}
    onSend={(text) => { if (text.trim()) void run("message", { message: text.trim(), ...(draft ? { draft } : {}) }); }}
    proposal={proposal} proposalEdited={proposalEdited} onApply={() => void run("apply", { proposalId: proposal?.id })}
    preview={proposal?.draft.node === "report" && state.report
      ? <ReportChangePreview state={state} proposed={proposal.draft.value} regenerate={proposal.action === "generate"} />
      : proposal ? <ProposalPreview draft={proposal.draft} /> : null} />;
  // Saving a local edit must not unmount the editor while the server is responding.
  const savingReport = pending && pendingCommand?.action === "save" && pendingCommand.node === "report";
  const savingChapters = pending && pendingCommand?.action === "save_chapters";
  const canRead = node === "report" && !waiting && (!processing || asking || savingReport || savingChapters) && Boolean(reportDocument);
  const sourceCount = browsableSources(state.sources).length;
  const hasSources = sourceCount > 0;
  const hasOutput = canRead || (!state.report && Boolean(state.reportDraft || hasRenderableReportPreview));
  const panel = view === "history" && state.reportPrevious ? "history"
    : view === "sources" && hasSources ? "sources"
    : hasOutput && view !== "activity" ? "output" : "activity";
  const writing = waiting && !resumeReport && Boolean(state.reportStream) && !hasOutput;

  const hideSteps = reportVisible && !chaptersOpen;
  const previousSteps = { sessionId, available: visualStage.available, navigate: navigateVisual };
  const openPanel = (target: PaperView) => {
    setView(target);
    setActivityOpen(true);
    requestAnimationFrame(() => document.getElementById("research-activity")?.focus({ preventScroll: true }));
  };
  const showRun = waiting && !asking;
  const startingReport = pending && (pendingCommand?.action === "retry" || pendingCommand?.action === "generate_report");
  const submittingRetry = showRun && startingReport && state.version < commandVersion.current;
  const returnToText = hasOutput && panel === "activity";
  const showReport = () => openPanel(showRun ? "activity" : canRead ? "output" : panel);
  // Coverage is recomputed on final persistence, not on each streamed chapter.
  // Preserve meaningful search evidence while waiting for a report verdict.
  const unansweredPlan = !state.report && !state.reportDraft && !state.coverage?.some(item => item.status !== "missing");
  const pendingCoverage = (showRun && (state.currentNode === "report" || startingReport))
    || ((showRun || resumeReport) && unansweredPlan);
  const canAdjustChapters = reportVisible && state.availableNodes.includes("research");
  const chapterWorkspace = <ResearchChaptersWorkspace
    onDirtyChange={setChaptersDirty} runtime={state} disabled={busy}
    restore={chapterRestore ? { outline: chapterRestore, consumed: () => setChapterRestore(undefined) } : undefined}
    onSave={(value) => void run("save_chapters", { node: "outline", draft: { node: "outline", value } })}
    onOptimize={(value) => void run("message", { node: "outline", draft: { node: "outline", value }, message: "基于当前章节和已有研究证据优化章节结构、目标与小节，保留来源和证据局限。" })} />;
  const hasPrimaryActions = !finishedReport || resumeReport;
  const editing = panel === "output" && canRead && (reportEditor === "markdown" || (reportEditor === "chapters" && canAdjustChapters));
  const more = canRead && panel === "output" && <div className="research-paper-more" data-testid={hasPrimaryActions ? undefined : "research-report-actions"}>
    <ResearchReportMenu compact
      assistant={{ open: reportAssistantOpen, toggle: toggleReportAssistant }}
      previous={finishedReport ? previousSteps : undefined}
      dirty={markdownDirty || chaptersDirty} disabled={busy || Boolean(proposal)}
      onRegenerate={() => void run("generate_report", { node: "report" })}>
      <DropdownMenuItem disabled={busy || chaptersDirty} onSelect={() => setReportEditor("markdown")}>
        <FilePenLine aria-hidden className="size-4" />{t("research.live.editMarkdown")}
        {markdownDirty && <span aria-hidden className="ml-auto text-12 text-muted-foreground">{t("research.plan.dirty")}</span>}
      </DropdownMenuItem>
      {canAdjustChapters && <DropdownMenuItem disabled={busy || markdownDirty} onSelect={() => setReportEditor("chapters")}>
        <ListTree aria-hidden className="size-4" />{t("research.live.adjustChapters")}
        {chaptersDirty && <span aria-hidden className="ml-auto text-12 text-muted-foreground">{t("research.plan.dirty")}</span>}
      </DropdownMenuItem>}
    </ResearchReportMenu>
  </div>;

  const notices = (submittingRetry || (asking && state.version === followUp?.version)) && (state.errorCode || expired) ? null : <>
        {proposal && !waiting && <p role="status" className="rounded-lg border border-primary/30 bg-muted/30 px-4 py-3 text-12" data-testid="research-conversation-draft">{t("research.live.proposal", { label: t(`research.node.${node}`) })}{proposalEdited && t("research.live.proposalEdited")}</p>}
    {recovery && <details className="rounded-lg border border-border bg-muted/30 px-4 py-3 text-12" data-testid="research-recovery"><summary className="cursor-pointer font-medium">{t("research.recovery.heading")}{recovery.draft ? t("research.recovery.draftLabel") : ""}</summary><div className="mt-3 space-y-3">
      <p role="status" className="text-12">{recovery.synchronized ? processing ? t("research.recovery.processing") : t("research.recovery.loaded") : t("research.recovery.unsynchronized")}{recovery.draft && t("research.recovery.draftPreserved")}</p>
      {recovery.draft && <details className="text-12"><summary>{t("research.recovery.viewDraft")}</summary><ProposalPreview draft={recovery.draft} /></details>}
      {latestRecoveryDraft && <details className="text-12"><summary>{t("research.recovery.viewServer")}</summary><ProposalPreview draft={latestRecoveryDraft} /></details>}
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" disabled={pending} onClick={() => void recoverProgress(sessionId)}>{t("research.recovery.reload")}</Button>
        <Button disabled={!recovery.synchronized || processing} onClick={() => finishRecovery(false)}>{t("research.recovery.useLatest")}</Button>
        {recovery.draft && <Button variant="outline" disabled={!recovery.synchronized || processing || !state.availableNodes.includes(recovery.node)} onClick={() => finishRecovery(true)}>{node === "report" ? t("research.recovery.editContent") : t("research.recovery.editDraft")}</Button>}
      </div>
    </div></details>}
    {creditNotice && <CreditFailureDetails notice={creditNotice} />}
    {!creditNotice && !inlineSaveError && (error || ((node === state.currentNode || (reportVisible && state.currentNode === "research")) && state.errorCode)) && <p role="alert" className="text-12 text-destructive">{state.sourcePolicy?.mode === "materials" && state.errorCode === "RESEARCH_SOURCES_REQUIRED" ? t("studioSuite.research.live.materialsInsufficient") : t(finishedReport && failureKey === "research.error.RESEARCH_WORKFLOW_UNAVAILABLE" ? "research.error.savedReport" : failureKey)}</p>}
    {!readingReport && node !== "research" && state.legacyCheckpoint && <details className="rounded-lg border border-border bg-muted/30 px-4 py-3 text-12 text-muted-foreground"><summary>{t("research.legacy.heading")}</summary><p className="mt-2">{t("research.legacy.status", { status: t(state.legacyCheckpoint.status === "completed" ? "ui.completed" : "ui.inProgress") })}</p><p>{t("research.legacy.topic", { topic: state.legacyCheckpoint.brief.topic })}</p><ul>{state.legacyCheckpoint.directions.versions.at(-1)?.items.map((item) => <li key={item.id}>{item.title}：{item.description}</li>)}</ul><ul>{state.legacyCheckpoint.outline.versions.at(-1)?.items.map((item) => <li key={item.id}>{item.title}：{item.questions.join("；")}</li>)}</ul></details>}
    {expired && !recovery && !error && !state.errorCode && <p role="alert" className="text-12 text-destructive">{t("research.live.interrupted")}</p>}
        {reportVisible && !processing && !readingReport && <GuidedResearchEvidenceWarning state={state} />}
    {reportVisible && !chaptersOpen && resumeReport && !waiting && !readingReport && (!state.reportDraft || node === "research") && reportActions}
  </>;
  const planPending = waiting && (startingPlan || visualStage.current === "plan");
  const retryPlan = state.executionGoal === "plan" && Boolean(state.errorCode || expired);
  const showPlanRecovery = viewedNode === "directions" || (viewedNode === "outline" && !draft && retryPlan);
  const planBrief = draft?.node === "brief" ? draft.value : state.brief;
  const projectTitle = researchName?.trim() && researchName !== C.DEFAULT_RESEARCH_NAME ? researchName : state.brief.topic;
  const focused = activityOpen && canRead && !editing && focusReading;
  const shellAssistant = chaptersOpen || reportVisible || planPending ? null : conversation;
return <GuidedResearchSixStepShell hideSteps={hideSteps} researchName={guidedResearchHeading(state, researchName)} hasUnsavedChanges={Boolean(message.trim()) || chaptersDirty || markdownDirty || Boolean(draft && JSON.stringify(draft) !== JSON.stringify(draftOf(state, node)))} sessionId={sessionId} current={chaptersOpen && (browsing || !loadingNode) ? "chapters" : visualStage.current} running={processing && !asking ? toGuidedResearchVisualStage({ currentNode: executingNode, availableNodes: state.availableNodes }).current : undefined} completed={state.completed} completedStages={completedStages} available={visualStage.available} onBack={onBack} onNavigate={navigateVisual} onHistoryNavigate={restoreVisualRoute} assistant={shellAssistant} assistantOpen={reportAssistantOpen} onAssistantOpenChange={setReportAssistantOpen} main={<div className="max-w-none space-y-4" data-layout="signed-desktop" data-testid={`research-flow-${node === "research" ? "search" : node}`}>
    <GuidedResearchStepLayout>
      <div className="space-y-5">
        {!planPending && (!reportVisible || chaptersOpen) && (visualStage.current === "plan"
          ? <div className="mx-auto w-full max-w-3xl px-3 empty:hidden">{notices}</div> : notices)}
        {reportVisible && !chaptersOpen && <>
          <div className={activityOpen ? "research-split" : "mx-auto max-w-2xl"} data-reading={focused || undefined}>
            <aside className="research-chat" hidden={focused}>
              <div className="research-context space-y-4 overflow-y-auto p-3">
                <p className="ml-auto max-h-32 w-fit max-w-full overflow-y-auto break-words rounded-3xl bg-muted px-5 py-3">
                  <span className="mb-1 block text-xs text-muted-foreground">{t("research.reader.project")}</span>
                  {projectTitle}
                </p>
                <ResearchReportPlan sessionId={sessionId} coverage={pendingCoverage ? undefined : state.coverage} outline={state.outline} previous={finishedReport && canRead ? undefined : previousSteps}
                  running={processing && !asking} onShowReport={showReport} />

                {canRead && <div className="space-y-1">
                  {finishedReport && <p className="text-sm font-medium" role="status">{t("research.canvas.ready")}</p>}
                  <ResearchViewLinks view={activityOpen ? panel : null} count={sourceCount} select={openPanel} />
                </div>}
                {showRun ? <ResearchRunSummary state={state} sourceCount={sourceCount} open={activityOpen} submitting={submittingRetry}
                  background={state.busy && !isLocalOrGuestResearchSessionId(sessionId)} trigger={activityTrigger}
                  returnToText={returnToText} onSelect={() => openPanel(returnToText ? "output" : "activity")} />
                : <button type="button" className="flex w-full items-start gap-3 rounded-2xl research-result p-4 text-left transition-colors" aria-expanded={activityOpen} ref={activityTrigger} aria-controls="research-activity" onClick={showReport}>
                  <Globe2 aria-hidden className="size-6 shrink-0" />
                  <span className="min-w-0 flex-1 break-words">
                    <span className="line-clamp-2 font-medium" title={reportDocument?.title || state.brief.topic}>{reportDocument?.title || state.brief.topic}</span>
                    <span className="mt-2 block text-sm research-caption">
                      {!activityOpen && <span className="mr-2 font-medium">{t("research.reader.returnPanel")}</span>}
                      <span className={activityOpen && !canRead ? "max-[359px]:sr-only" : undefined}>{canRead ? t("research.report.online") : t("research.notes.activity")} · </span>
                      {t("research.canvas.sources", { count: sourceCount })}
                    </span>
                  </span>
                  <ArrowUpRight aria-hidden className="size-5 shrink-0" />
                </button>}
              </div>
              <div className="research-composer">
                <div className="research-notices">{notices}</div>
                <button className="mb-2 rounded-full bg-muted px-4 py-2 text-sm" type="button" aria-expanded={reportAssistantOpen} aria-controls={composerHidden ? undefined : "research-composer-panel"} onClick={() => { setComposerHidden(false); setReportAssistantOpen(!reportAssistantOpen); }}>{t("research.assistant.launcher")}<ChevronDown aria-hidden className={reportAssistantOpen ? "size-4" : "size-4 rotate-180"} /></button>
                {!composerHidden && <div id="research-composer-panel" data-expanded={reportAssistantOpen} data-testid="guided-research-six-step-assistant">{conversation}</div>}
              </div>
            </aside>
            <ResearchPaper report={canRead ? reportDocument : null} more={more}
              editor={editing ? {
                title: t(reportEditor === "markdown" ? "research.live.editMarkdown" : "research.live.adjustChapters"),
                back: () => setReportEditor(null),
              } : undefined}
              prompt={value => {
                setFocusReading(false);
                setComposerHidden(false);
                setMessage(current => [current, value].filter(Boolean).join("\n"));
                requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>(".research-composer textarea")?.focus());
              }}
              files={canRead && reportDocument && <>{!isLocalOrGuestResearchSessionId(state.sessionId) && <ResearchReportFileActions sessionId={state.sessionId} reportVersion={state.version} disabled={busy || !state.completed || Boolean(state.errorCode) || Boolean(state.reportDraft)} />}{node === "report" && publishedReport && state.completed && reportDocument && !reportDocument.unresolvedReferences && !busy && !markdownDirty && !chaptersOpen && !state.proposal && <ResearchDelivery report={reportDocument} stamp={stamp} />}{publishedReport && state.completed && !reportDocument.unresolvedReferences && !busy && !markdownDirty && !state.proposal &&
            <ReportHandoff report={{...reportDocument, headings: reportHeadings}} projectId={typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("projectId")} />}</>}
              topic={projectTitle} timeRange={state.brief.timeRange} view={panel} select={setView}
              focused={focused} toggleFocus={canRead ? () => setFocusReading(!focused) : undefined}
              open={activityOpen} close={() => {
                setFocusReading(false);
                setActivityOpen(false);
                if (focused) requestAnimationFrame(() => activityTrigger.current?.focus({ preventScroll: true }));
                else activityTrigger.current?.focus({ preventScroll: true });
              }} output={hasOutput}
              sources={sourceCount} history={Boolean(state.reportPrevious)} writing={writing}>

              <div className="mx-auto max-w-4xl px-6 pb-4 sm:px-12" hidden={canRead && panel === "output"}>
                {(!canRead || panel === "activity") && <div hidden={panel !== "activity"}>
                  <GuidedResearchExecutionTimeline state={state} interrupted={expired || state.errorCode === "RESEARCH_EXECUTION_INTERRUPTED"} compact />
                  <ResearchReview key={state.sessionId} state={state} />
                  <ResearchLiveNotes state={state} />
                </div>}
                <div hidden={panel === "history" || panel === "sources" || (hasOutput && panel !== "output")}>
                {reportVisible && !displayReport && <GuidedResearchQualityDraft state={state} actions={reportCommandActions} moreActions={reportAssistantMenuAction} onRegenerate={() => void run("generate_report", { node: "report" })} />}
                {reportVisible && !writing && !state.report && !state.reportDraft && (state.reportStream || (!state.report && state.reportCheckpoint)) && <GuidedResearchReportPreview state={state} submitting={submittingRetry} interrupted={expired || state.controlStatus === "paused"} moreActions={showReportRecoveryActions ? undefined : reportAssistantMenuAction} onRegenerate={() => void run("generate_report", { node: "report" })} />}
                </div>
                {hasSources && <div hidden={panel !== "sources"}><GuidedResearchSourceWorkspace
                  references={canRead ? reportDocument?.references : undefined}
                  selected={panel === "sources" ? citation.selected : null}
                  onClear={citation.clear} onReturn={citation.close}
                  state={draft?.node === "research" ? { ...state, sources: state.sources.map(source => ({ ...source, decision: draft.value.find(entry => entry.id === source.id)?.decision ?? source.decision })) } : state} actions={null} /></div>}
                <div hidden={panel !== "activity"}>{viewedNode === "research" && !waiting && researchFailed && <details data-testid="research-failed-tasks" className="text-sm"><summary className="cursor-pointer text-muted-foreground">{t("research.live.failedSummary", { count: state.tasks.filter((task) => task.status === "failed").length })}</summary><ul className="mt-2 space-y-2">{state.tasks.filter((task) => task.status === "failed").map((task) => <li key={task.id}><span className="font-medium">{task.title || task.query}</span><p className="text-muted-foreground">{t(task.errorCode === "RESEARCH_SEARCH_TIME_BUDGET_EXCEEDED" ? "research.search.interrupted" : errors[task.errorCode ?? ""] ?? "research.search.incomplete")}</p></li>)}</ul></details>}</div>
              </div>
              <div hidden={panel !== "output"}>
                {canRead && reportDocument && <GuidedResearchReportWorkspace
                  actions={null} metrics={null} limitation={null}
                  document={<div data-testid="research-report" data-layout="full-width-report">
                    <div hidden={editing} className="space-y-5">
                      {hasPrimaryActions && <WorkflowActionBar placement="inline" data-testid="research-report-actions">{reportCommandActions}</WorkflowActionBar>}
                      <CitationNavigation.Provider value={(ref, origin) =>
                        browsableSources(state.sources).some(source => source.decision === "accepted"
                          && researchReferenceUrl(source.url) === ref.url) && citation.open(ref, origin)}>
                        <ResearchReportArticle document={reportDocument} stamp={stamp} />
                      </CitationNavigation.Provider>
                    </div>
                    {reportMarkdownDocument && <div data-report-editor hidden={reportEditor !== "markdown"}>
                      <GuidedResearchMarkdownWorkspace initiallyEditing onDirtyChange={setMarkdownDirty} document={reportMarkdownDocument} saving={busy} onSave={async (markdown) => {
                        const parsed = parseGuidedResearchMarkdown({ document: reportMarkdownDocument, markdown });
                        if (!parsed.ok) {
                          const error = parsed.errors[0]!;
                          return { ok: false, messageKey: error.code === "immutable_provenance" ? "research.markdown.parse.provenance" : error.code === "immutable_citation" ? "research.markdown.parse.citations" : error.heading ? "research.markdown.parse.missing" : "research.markdown.parse.required", ...(error.heading ? { messageParams: { heading: parsed.errors.map(item => item.heading).filter(Boolean).join(" / ") } } : {}) };
                        }
                        const saved = await run("save", { draft: parsed.draft });
                        return saved ? { ok: true } : { ok: false, messageKey: "research.markdown.reportNotSaved" };
                      }} provenance={t("research.markdown.reportProvenance")} />
                    </div>}
                    {canAdjustChapters && (reportEditor === "chapters" || chaptersDirty) && <div data-report-editor hidden={reportEditor !== "chapters"}>
                      {chapterWorkspace}
                    </div>}
                  </div>}
                />}
              </div>
              {!canRead && !processing && canAdjustChapters && <div hidden={panel !== "output" && (panel !== "activity" || hasOutput)} className="px-6 py-2 text-sm text-muted-foreground sm:px-12">
                <details open={chapterDetailsOpen} onToggle={event => {
                  setChapterDetailsOpen(event.currentTarget.open);
                  if (event.currentTarget.open) setChapterDetailsMounted(true);
                }}>
                  <summary className="cursor-pointer text-sm font-medium">{t("research.live.adjustChapters")}</summary>
                  {chapterDetailsMounted && chapterWorkspace}
                </details>
              </div>}
              {panel === "history" && <div className="mx-auto max-w-4xl px-6 py-4 sm:px-12"><GuidedResearchReportHistory state={state} standalone /></div>}
            </ResearchPaper>
          </div>
        </>}
        {planPending ? <ResearchPlanLoading topic={planBrief.topic} goal={planBrief.goal}
          confirmed={state.generatedNodes.includes("brief")}
          onViewBrief={state.availableNodes.includes("brief") ? () => navigateVisual("import") : undefined} />
          : waiting && !reportVisible ? <ResearchLoading node={viewedNode} /> : <>
        {pending && chaptersOpen && <p role="status">{t("research.live.preparingChapters")}</p>}
        {viewedNode === "brief" && draft?.node === "brief" && (
          <GuidedResearchEntryPanel
            loading={busy}
            disabled={busy || Boolean(proposal) || !validDraft}
            onContinue={continueToPlan}
            brief={<>
              <ResearchMethod goal={draft.value.goal} limit={briefLimit} disabled={busy || Boolean(proposal)} change={changeGoal} />
              <ResearchBriefField value={draft.value.goal} limit={briefLimit} busy={busy}
                disabled={Boolean(proposal) || !validDraft} submit={continueToPlan} change={changeGoal} />
              <ResearchScopeEditor brief={draft.value} disabled={busy || Boolean(proposal)}
                change={value => setDraft({ node: "brief", value })} />
            </>}
          />
        )}
        {showPlanRecovery && <ResearchPlanRecovery topic={state.brief.topic} goal={state.brief.goal}
          onViewBrief={() => navigateVisual("import")} disabled={busy || Boolean(proposal) || Boolean(recovery)}
          retry={retryPlan} onSubmit={() => void (retryPlan ? run("retry") : run("prepare_plan", {
            node: "directions", ...(draft?.node === "directions" ? { draft } : {}),
          }))} />}
        {viewedNode === "outline" && draft?.node === "outline" && <GuidedResearchPlanPanel brief={state.brief} topic={projectTitle} loading={busy && loadingNode === "research"} onBack={() => navigateVisual("import")} disabled={busy || Boolean(proposal) || !validDraft || markdownDirty} onConfirm={() => void run("generate_report", { draft })}
          plan={<GuidedResearchPlanEditor language={C.guidedResearchReportFraming(state.brief).language} value={draft.value} persistedValue={state.outline} onCancel={() => setDraft({ node: "outline", value: state.outline })} disabled={busy || Boolean(proposal)} onDirtyChange={setMarkdownDirty} onSave={async (value) => Boolean(await run("save", { draft: { node: "outline", value } }))} />}
        />}
        {researchBlocked && !waiting && !error && !state.errorCode && !expired && state.controlStatus !== "paused" && <p role="status" className="text-12 text-muted-foreground">{researchRunning ? t("research.live.searchRunning") : t("research.live.searchRequired")}</p>}

        </>}
        {reportVisible && (!resumeReport || publishedReport) && !readingReport && !waiting && (!state.reportDraft || node === "research") && reportActions}
        {!reportVisible && node !== "research" && !showPlanRecovery && !chaptersOpen && !waiting && !recovery && (state.errorCode || expired) && <div className="flex justify-end"><Button variant="primary" loading={busy} disabled={busy} onClick={() => void run("retry")}>{t("research.live.retry")}</Button></div>}
      </div>
    </GuidedResearchStepLayout>
  </div>} />;
}
