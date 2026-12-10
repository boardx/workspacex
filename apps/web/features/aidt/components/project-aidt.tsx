"use client";
import { confirmAidtPrototypeEntityHandoff } from "../lib/aidt-prototype-handoff";
import type { AidtGuideState } from "@repo/contracts/aidt-workshop/guide";
import { readAidtGuideMaterials } from "@repo/contracts/aidt-workshop/guide";
import { ApiError } from "@/lib/api-client";
import { hasAidtPreparationOutput } from "../lib/aidt-output-documents-preparation";
import { confirmAidtGuideArtifact, hasAidtGuideArtifact } from "../lib/aidt-guide-artifact";
import { saveGuideTestOrReport } from "../lib/aidt-guide-final-report-test";
import { confirmAidtGuideVerification } from "../lib/aidt-guide-verification";
import { confirmAidtGuideTestMaterials } from "../lib/aidt-guide-test-materials";
import { isVerificationQuestionConfirmed } from "@repo/contracts/aidt-workshop/aidt-verification-loop";
import { hasAidtTestMaterials } from "@repo/contracts/aidt-workshop/aidt-test-materials";
import { AidtTestGroupIteration } from "./aidt-test-group-iteration";
import { AidtTestMaterialsPanel } from "./aidt-test-worksheets";
import { AidtFieldGuide } from "./aidt-field-guide";
import { AidtWhiteboardTimer } from "./aidt-whiteboard-timer";
import { StageDraft, aidtInterviewTitle } from "@repo/contracts/aidt-stages";
import * as React from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import { useOptionalSession } from "@/components/session/session-provider";
import { AidtPersonalCheckpointPanel } from "./aidt-personal-checkpoint-panel";
import { AidtEntityCardDirectory } from "./aidt-entity-card";
import { AidtSharedStagePanel } from "./aidt-shared-stage-panel";
import { useAidtSharedStages, aidtSharedDraftSignature } from "../lib/use-aidt-shared-stages";
import { useAidtPersonalCheckpoints, aidtCheckpointKey } from "../lib/use-aidt-personal-checkpoints";
import type { AidtPersonalStageCheckpoint, AidtPersonalStageScope } from "../lib/aidt-stage-persistence";
import type { AidtSavedContextReference } from "../lib/aidt-chat-saved-context";
import { isAidtModuleEnabled } from "../lib/aidt-module-config";
import { isProjectMemberChatEnabled } from "@/lib/project-member-chat-config";
import { emptyAidtUiDrafts, aidtUiReportMarkdown, aidtUiStageSummary, type AidtUiDrafts, type AidtUiStageDraft } from "@/features/aidt/lib/aidt-ui-drafts";
import { aidtDraftScope, aidtResourceScope, hasAidtIdentity } from "@/features/aidt/lib/aidt-state-scope";
import { AidtStageJourney, type AidtReviewCheckpoint } from "@/features/aidt/components/aidt-stage-journey";
import { AidtStageNavigation } from "@/features/aidt/components/aidt-stage-navigation";
import { AidtAssistantPanel } from "@/features/aidt/components/aidt-assistant-panel";
import { hasAidtInterviewSyntheticAsr } from "@repo/contracts/aidt-test-research";
import { useAidtInterviewReconcile } from "../lib/use-aidt-interview-reconcile";
import { AidtInterviewSaveState } from "./aidt-interview-save-state";
import { AidtInterviewConversation } from "./aidt-interview-conversation";
import { WorkshopMaterialsSlot, AidtCardLayout } from "./aidt-card-layout";
import { AidtCardArtifact } from "./aidt-card-artifact";
import { AidtReportVersions } from "./aidt-report-versions";
import { AidtInterviewWorkspace } from "./aidt-interview-workspace";
import { AidtDefinitionCandidateChat, AidtDefinitionChatArtifact, AidtDefinitionDirectory } from "./aidt-definition";
import { AidtIdeaConversation } from "./aidt-idea-conversation";
import { aidtBrainstormTitle, readAidtBrainstorm, readAidtBrainstorms } from "@repo/contracts/aidt-brainstorm";
import { AidtBrainstormConversation, AidtBrainstormDirectory } from "./aidt-brainstorm";
import { AidtIdeaDirectory } from "./aidt-idea-directory";
import { AidtPrototypeDirectory } from "./aidt-prototype-directory";
import { AidtTestConversation } from "./aidt-test-conversation";
import { AidtTestGroupDirectory } from "./aidt-test-group-directory";
import { listAidtConfirmedPrototypeEntities } from "../lib/aidt-prototype-handoff";
import { isAidtInterviewArchived, isAidtObservation, readAidtInterviews } from "../lib/aidt-interviews";
import { aidtDefinitionEntityKind } from "../lib/aidt-definition-chat";
import { readAidtDefinition, readAidtDefinitionEntities, readAidtDefinitionSelection } from "../lib/aidt-definition";
import { readAidtStage, saveAidtStage, readAidtStageRevision, type AidtSharedStage } from "../lib/live-aidt-stages";
import { AidtSheetBrand } from "./aidt-sheet-brand";
import { stageEntryIds } from "../lib/aidt-stage-entry";
import { AidtStageEntry } from "./aidt-stage-entry";
import { AidtProblemEntry } from "./aidt-problem-entry";
import { AidtProblemDirectory } from "./aidt-problem-directory";
import { listAidtProblems, readAidtProblemEntityDraft, updateAidtProblemEntity } from "../lib/aidt-problem-entities";
import { AidtStageOutput } from "@/features/aidt/components/aidt-stage-output";
import { AidtReportDirectory } from "./aidt-report-directory";
import { AidtReportConversation } from "./aidt-report-conversation";
import { AidtReportPreview } from "@/features/aidt/components/aidt-report-preview";
import { aidtReportChatHref } from "../lib/aidt-report-task";
import { AidtStageBridge } from "@/features/aidt/components/aidt-stage-bridge";
import { AidtMaterials } from "@/features/aidt/components/aidt-materials";
import { offerComposerDraft, type ComposerOfferResult } from "@/lib/chat-workbench/use-composer-draft";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { AIDT_STEPS, aidtHref, aidtStep } from "@/features/aidt/lib/project-aidt";
import { listProjectResources, type ProjectResourceKind } from "@/lib/live-project-resources";
import { AidtEvidenceGuide } from "@/features/aidt/components/aidt-learning-guide";
import { WorkshopReview, WorkshopShareStep, WorkshopStageResult } from "./aidt-workshop-review";
import workshopStyles from "./aidt-workshop.module.css";
import { ChatPhotoUploadSlot } from "@/components/chat/chat-photo-upload-slot";
import { WorkshopFacilitator } from "./aidt-workshop-facilitator";
import { AidtDashboard } from "@/features/aidt/components/project-aidt-dashboard";
import { ProjectConversations } from "@/components/project/project-conversations";
import { ProjectResourceSection, projectResourceHref, describeProjectResourceFailure } from "@/components/project/project-resource-section";
import { ProjectEvidenceSection } from "@/components/project/project-evidence-section";
import type { ProjectResearchSub } from "@/components/project/project-links";

import { AidtArtifactShelf } from "./aidt-artifact-shelf";
import { AidtStageHistory } from "./aidt-stage-history";
import { readAidtTestGroups, resetAidtTestRound } from "../lib/aidt-test-groups";
import { AidtNextRound } from "./aidt-next-round";
import { AidtRoundNavigation } from "./aidt-round-navigation";
import { ArrowLeft } from "lucide-react";
import { ChatHostConversationContext } from "@/components/chat/chat-host-panel";
import { AidtProblemCandidates } from "./aidt-problem-candidates";
import { AidtProblemChatReview } from "./aidt-problem-chat-review";
import { AidtProblemWorkspace } from "./aidt-problem-workspace";
import { useAidtWorkshopProgress } from "../lib/use-aidt-workshop-progress";
import { useAidtConfirmedStages } from "../lib/use-aidt-confirmed-stages";
import { useAidtReportReview } from "../lib/use-aidt-report-review";
import { AidtRoundCompletion } from "./aidt-round-completion";
import { aidtStageContextReferences } from "../lib/aidt-native-context-selector";
import { getAidtPrototypeGenerationReadiness } from "../lib/aidt-verification-loop";
import { AidtPrototypeConversation, AidtPrototypeEntityOutput } from "./aidt-prototype-handoff";
import { AidtPrototypeImage } from "./aidt-prototype-image";
import { bindAidtPrototypeTextOutput, readAidtPrototypeTextConfirmation } from "../lib/aidt-prototype-text-state";
import { updateAidtPrototypeReference } from "../lib/aidt-prototype-reference";
import { updateAidtPrototypeEntityDraft, aidtPrototypePreparationError, readAidtConfirmedPrototypeHandoff, readAidtPrototypeEntityDraft, readAidtPrototypeInputSelection } from "../lib/aidt-prototype-handoff";

const loading = () => <p role="status" className="p-4 text-12 text-muted-foreground">正在加载工作区…</p>;
const Chat = dynamic(() => import("@/features/aidt/components/project-aidt-chat").then((m) => m.ProjectAidtChat), { loading });
const Transcription = dynamic(() => import("@/components/rec/transcription-history").then((m) => m.TranscriptionHistory), { loading });
const Design = dynamic(() => import("@/features/aidt/components/aidt-design-workspace").then((m) => m.AidtDesignWorkspace), { loading });

const TOOLS = {
  outcome: "成果", context: "资料", report: "小组报告", chat: "讨论与产出物", sources: "真实证据", transcript: "转录资料", record: "个人录音笔记",
  whiteboard: "白板", design: "原型设计", research: "资料研究", itv: "AI 模拟访谈",
} as const;
type Tool = keyof typeof TOOLS;
const STEP_TOOLS: Record<number, readonly Tool[]> = {
  1: ["chat", "outcome", "context", "whiteboard"],
  2: ["chat", "outcome", "context", "sources", "transcript", "record"],
  3: ["chat", "outcome", "context", "sources", "whiteboard"],
  4: ["chat", "outcome", "context", "whiteboard", "design"],
  5: ["chat", "outcome", "context", "design", "whiteboard"],
  6: ["chat", "outcome", "context", "report", "sources", "transcript", "record", "design"],
};

function readInterviewProblemSource(fields: Record<string, string>, interviewId: string) {
  const raw = fields["interviewRecord:" + interviewId];
  if (!raw) return undefined;
  try {
    const record = JSON.parse(raw) as { id?: string; problemEntityId?: string; topicRevision?: number };
    if (record?.id === interviewId && typeof record.problemEntityId === "string"
      && Number.isInteger(record.topicRevision) && record.topicRevision! > 0) {
      return { id: record.problemEntityId, revision: record.topicRevision! };
    }
  } catch {
    return undefined;
  }
}

export function ProjectAidt({ projectId, projectName, sub, canWrite, activePrototypeId, activeEntityId }: { projectId: string; projectName?: string; sub: string | null; canWrite: boolean; activePrototypeId?: string; activeEntityId?: string }) {
  const identity = useOptionalSession()?.session;
  const authenticated = hasAidtIdentity(identity);
  const search = useSearchParams();
  const reportEntityId = search.get("step") === "6" && search.get("summary") === "1" ? activeEntityId ?? search.get("entity") ?? undefined : undefined;
  const reportDraftKey = reportEntityId && reportEntityId !== "group-report" ? `entity:${reportEntityId}` : "legacy";
  const uiScope = aidtDraftScope(identity, projectId);
  const latestUiScope = React.useRef(uiScope); latestUiScope.current = uiScope;
  // Actor keys can recur (A -> B -> A). Old local reads belong to the earlier
  // lifecycle even when the returning actor and default candidate IDs match.
  const uiLifecycle = React.useRef({ scope: uiScope, generation: 0 });
  if (uiLifecycle.current.scope !== uiScope) uiLifecycle.current = { scope: uiScope, generation: uiLifecycle.current.generation + 1 };
  const uiGeneration = uiLifecycle.current.generation;
  const uiLifecycleKey = JSON.stringify([uiScope, uiGeneration]);
  const latestCanWrite = React.useRef(canWrite); latestCanWrite.current = canWrite;
  type UiState = { scope: string; drafts: AidtUiDrafts; checkpoints: Record<number, AidtReviewCheckpoint[]>; revision: number; reports: Record<string, { text: string; sourceRevision: number }> };
  const freshUi = React.useCallback((): UiState => ({ scope: uiScope, drafts: emptyAidtUiDrafts(), checkpoints: {}, revision: 0, reports: {} }), [uiScope]);
  const [photoSlot, setPhotoSlot] = React.useState<HTMLSpanElement | null>(null);
  const [ui, setUi] = React.useState<UiState>(freshUi);
  const currentUi = ui.scope === uiScope ? ui : freshUi();
  React.useEffect(() => { setUi((old) => old.scope === uiScope ? old : freshUi()); }, [uiScope, freshUi]);
  function updateStage(id: number, mutate: (old: AidtUiStageDraft) => AidtUiStageDraft) {
    const expectedScope = uiScope;
    setUi((old) => {
      if (latestUiScope.current !== expectedScope || uiLifecycle.current.generation !== uiGeneration || !latestCanWrite.current) return old;
      const base = old.scope === expectedScope ? old : freshUi();
      return { ...base, revision: base.revision + 1, drafts: { ...base.drafts, [id]: id === 1 && activeEntityId ? updateAidtProblemEntity(base.drafts[id]!, activeEntityId, mutate) : mutate(base.drafts[id]!) } };
    });
  }
  function changeReport(text?: string) {
    const expectedScope = uiScope;
    setUi((old) => {
      if (latestUiScope.current !== expectedScope || uiLifecycle.current.generation !== uiGeneration || !latestCanWrite.current) return old;
      const base = old.scope === expectedScope ? old : freshUi();
      const entry = {
        text: text ?? aidtUiReportMarkdown(base.drafts, { projectId, discoveryCardsRevision: shared.stages[2] && aidtSharedDraftSignature(base.drafts[2]!) === aidtSharedDraftSignature(shared.stages[2].content.draft) ? shared.stages[2].revision : undefined }),
        sourceRevision: text === undefined ? base.revision : base.reports[reportDraftKey]?.sourceRevision ?? base.revision,
      };
      return { ...base, reports: { ...base.reports, [reportDraftKey]: entry } };
    });
  }
  function keepCheckpoint(id: number) {
    if (!canWrite) return;
    const expectedScope = uiScope;
    setUi((old) => {
      if (latestUiScope.current !== expectedScope || uiLifecycle.current.generation !== uiGeneration || old.scope !== expectedScope || !latestCanWrite.current) return old;
      const text = aidtUiStageSummary(id, old.drafts[id]!);
      if (!text) return old;
      const previous = old.checkpoints[id] ?? [];
      if (previous[previous.length - 1]?.text === text) return old;
      return { ...old, checkpoints: { ...old.checkpoints, [id]: [...previous, { number: previous.length + 1, text }] } };
    });
  }
  const [threadShareTarget, setThreadShareTarget] = React.useState<HTMLDivElement | null>(null);
  const [referencePanel, setReferencePanel] = React.useState<HTMLDivElement | null>(null);
  const [historyScope, setHistoryScope] = React.useState<string | null>(null);
  const [toolsScope, setToolsScope] = React.useState<string | null>(null);
  const router = useRouter();
  const step = aidtStep(sub);
  const problemStep = step?.id === 1;
  const candidateKind = step?.id === 3 && !activeEntityId && (search.get("candidate") === "persona" || search.get("candidate") === "hmw")
    ? search.get("candidate") as "persona" | "hmw" : null;

  const syntheticInterview = step?.id === 2 && !!activeEntityId && hasAidtInterviewSyntheticAsr(currentUi.drafts[2]!.fields, activeEntityId);
  const interviewCard = step?.id === 2 && Boolean(activeEntityId) && !syntheticInterview;
  const [interviewEditScope, setInterviewEditScope] = React.useState<string | null>(null);
  const thread = search.get("thread");
  const resource = search.get("resource");
  const returnRevision = search.get("returnRevision");
  const allowed = step ? STEP_TOOLS[step.id] ?? ["chat"] : [];
  const rawTool = search.get("tool") as Tool | null;
  const isEntityReport = Boolean(activeEntityId && step?.id === 6 && search.get("summary") === "1");
  const requested = isEntityReport && rawTool === "outcome" ? "report" : !rawTool || !activeEntityId || rawTool === "chat" || rawTool === "outcome"
    || (step?.id === 5 && rawTool === "design" && resource === activeEntityId)
    || (isEntityReport && rawTool === "report") ? rawTool : "chat";
  const explicitResourceView = Boolean(resource && (requested === "design" || requested === "transcript"));
  const tool: Tool = !canWrite && requested === "record" && allowed.includes("transcript") ? "transcript" : requested && (allowed.includes(requested) || requested === "sources" || explicitResourceView) ? requested : "chat";
  const reportMode = step?.id === 6 && (tool === "chat" || tool === "report") && search.get("summary") === "1";
  const summaryThread = search.get("summaryThread");
  const prototypeEntityId = step?.id === 5 ? activeEntityId ?? activePrototypeId : undefined;
  const prototypeDraft = currentUi.drafts[5]!;
  const entityPrototypeDraft = prototypeEntityId ? readAidtPrototypeEntityDraft(prototypeDraft, prototypeEntityId) : null;
  const entityPrototypeGate = entityPrototypeDraft ? aidtPrototypePreparationError(entityPrototypeDraft) : "请先保存这份原型的验证问题和制作说明。";
  const prototypeGate = prototypeEntityId ? { ready: !entityPrototypeGate, reason: entityPrototypeGate } : getAidtPrototypeGenerationReadiness(prototypeDraft);
  const designAllowed = step?.id !== 5 || (!prototypeEntityId && Boolean(returnRevision)) || prototypeGate.ready;
  const ideaRevision = search.get("ideaRevision");
  const hmwRevision = step?.id === 4 ? search.get("hmwRevision") : null;
  const href = (nextTool: Tool, id?: string) => {
    let base = reportMode && (nextTool === "chat" || nextTool === "report")
      ? aidtReportChatHref(projectId, { tool: nextTool, threadId: summaryThread, stageThread: activeEntityId ? null : thread, entityId: reportEntityId, returnRevision })
      : aidtHref(projectId, step?.id, { tool: nextTool, resource: nextTool === "design" && prototypeEntityId ? prototypeEntityId : id, thread, returnRevision });
    if (search.get("returnEntity")) base += "&returnEntity=" + encodeURIComponent(search.get("returnEntity")!);
    if (!activeEntityId) return search.get("history") === "1" ? base + "&history=1" : candidateKind ? base + "&candidate=" + candidateKind : base;
    const [pathname, query] = base.split("?");
    const params = new URLSearchParams(query);
    params.set("entity", activeEntityId);
    if (search.get("history") === "1") params.set("history", "1");
    for (const key of ["entityRevision", "hmwRevision", "ideaRevision", "prototypeEntity", "prototypeRevision", "sourceId", "timestamp", "problemEntity", "problemRevision"]) {
      const value = search.get(key);
      if (value) params.set(key, value);
    }
    return pathname + "?" + params;
  };
  const activeInterview = step?.id === 2 && activeEntityId ? readAidtInterviews(currentUi.drafts[2]!.fields).find(item => item.id === activeEntityId) : undefined;
  const sourceProblem = step?.id === 2 && activeEntityId
    ? readInterviewProblemSource(currentUi.drafts[2]!.fields, activeEntityId)
    : undefined;
  const threadResolutionScope = JSON.stringify([uiLifecycleKey, step?.id, activeEntityId ?? (reportMode ? summaryThread : thread), reportMode]);
  const [resolvedThread, setResolvedThread] = React.useState<{ scope: string; id: string } | null>(null);
  const onResolvedThread = React.useCallback((id: string) => {
    if (latestUiScope.current !== uiScope || uiLifecycle.current.generation !== uiGeneration) return;
    setResolvedThread({ scope: threadResolutionScope, id });
  }, [uiScope, uiGeneration, threadResolutionScope]);
  const checkpointThread = canWrite ? resolvedThread?.scope === threadResolutionScope ? resolvedThread.id : null : thread;
  const checkpointScope: AidtPersonalStageScope | null = authenticated && identity?.currentOrgId && identity.userId && identity.sessionToken ? { orgId: identity.currentOrgId, userId: identity.userId, projectId, sessionToken: identity.sessionToken } : null;
  const shared = useAidtSharedStages({ enabled: isAidtModuleEnabled(), inheritPreviousStage: Boolean(activeEntityId) || search.get("history") !== "1", scope: checkpointScope, lifecycleKey: uiLifecycleKey, stageId: step?.id ?? null, activeIdeaEntityId: step?.id === 4 ? activeEntityId : undefined, drafts: currentUi.drafts, canWrite, reportEntityId, reportText: currentUi.reports[reportDraftKey]?.text ?? null, onHydrateReport: (markdown) => {
    setUi(old => {
      if (latestUiScope.current !== uiScope || uiLifecycle.current.generation !== uiGeneration) return old;
      const base = old.scope === uiScope ? old : freshUi();
      return { ...base, reports: { ...base.reports, [reportDraftKey]: { text: markdown, sourceRevision: base.revision } } };
    });
  }, onHydrate: (id, draft) => {
    // Loading authorized server content is a read projection, including in read-only projects.
    // The hook only hydrates untouched forms; explicit restore remains a separate student action.
    setUi(old => {
      if (latestUiScope.current !== uiScope || uiLifecycle.current.generation !== uiGeneration) return old;
      const base = old.scope === uiScope ? old : freshUi();
      return { ...base, revision: base.revision + 1, drafts: { ...base.drafts, [id]: draft } };
    });
  } });
  const savedProblemStage = shared.stages[1];
  const savedProblem = savedProblemStage?.content.draft ?? emptyAidtUiDrafts()[1]!;
  const problemDraft = activeEntityId ? readAidtProblemEntityDraft(savedProblem, activeEntityId) : savedProblem;
  const reportHistoryScope = checkpointScope ? { ...checkpointScope, lifecycleKey: uiLifecycleKey } : undefined;
  const reportText = currentUi.reports[reportDraftKey]?.text ?? null;
  const [pendingEntitySave, setPendingEntitySave] = React.useState<string | null>(null);
  const entitySaveScope = JSON.stringify([shared.writeKey, activeEntityId]);
  function requestEntitySave() {
    if (canWrite && step) setPendingEntitySave(entitySaveScope);
  }
  React.useEffect(() => {
    if (pendingEntitySave === null) return;
    if (pendingEntitySave !== entitySaveScope || !canWrite || shared.needsBaseReview) {
      setPendingEntitySave(null);
      return;
    }
    if (!shared.canSave) return;
    setPendingEntitySave(null);
    if (!shared.matchesServer) void shared.saveCurrent();
  }, [pendingEntitySave, entitySaveScope, canWrite, shared]);
  const latestHmwStage = shared.stages[3];
  const hmwSessionToken = checkpointScope?.sessionToken;
  const reportReview = useAidtReportReview({
    scope: JSON.stringify([uiLifecycleKey, identity?.sessionToken ?? null, reportDraftKey, activeEntityId ?? null, tool === "report", canWrite]),
    serverRevision: shared.report.serverRevision,
    markdown: currentUi.reports[reportDraftKey]?.text ?? aidtUiReportMarkdown(currentUi.drafts, {
      projectId, discoveryCardsRevision: shared.stages[2] && aidtSharedDraftSignature(currentUi.drafts[2]!) === aidtSharedDraftSignature(shared.stages[2].content.draft) ? shared.stages[2].revision : undefined,
    }),
    sources: shared.report.sourceStageRevisions ?? [], selectedSources: shared.report.selectedSources ?? [],
    canConfirm: Boolean(shared.report.canConfirm), initialPreview: reportMode,
  });
  const hmwScope = JSON.stringify([uiLifecycleKey, hmwSessionToken, hmwRevision]);
  const [historicalHmw, setHistoricalHmw] = React.useState<{ scope: string; stage: AidtSharedStage | null }>();
  React.useEffect(() => {
    if (hmwRevision === null || String(latestHmwStage?.revision) === hmwRevision || !hmwSessionToken) return;
    const revision = Number(hmwRevision);
    if (!Number.isInteger(revision) || revision < 1 || revision > 2147483647 || String(revision) !== hmwRevision) return;
    const controller = new AbortController();
    void readAidtStageRevision(projectId, 3, revision, hmwSessionToken, controller.signal)
      .then(stage => { if (!controller.signal.aborted) setHistoricalHmw({ scope: hmwScope, stage }); })
      .catch(() => { if (!controller.signal.aborted) setHistoricalHmw({ scope: hmwScope, stage: null }); });
    return () => controller.abort();
  }, [hmwRevision, latestHmwStage?.revision, hmwSessionToken, hmwScope, projectId]);
  const interviewReadback = useAidtInterviewReconcile(projectId, syntheticInterview ? activeInterview?.id : undefined, canWrite ? identity?.sessionToken ?? undefined : undefined, shared.matchesServer && shared.read?.phase === "ready" && shared.write.phase !== "saving", () => shared.refreshCurrentStage({ fallbackToReload: false }));
  const sharedContextRefs = React.useMemo(() => !activeEntityId && shared.read?.phase === "ready" && step ? aidtStageContextReferences(step.id, shared.stages) : [], [activeEntityId, shared.read, shared.stages, step]);
  const personal = useAidtPersonalCheckpoints({ enabled: isAidtModuleEnabled(), scope: checkpointScope, lifecycleKey: uiLifecycleKey, threadId: checkpointThread, stageId: step?.id ?? null, draft: step ? currentUi.drafts[step.id]! : null, canWrite, onRestore: (draft) => { if (step) updateStage(step.id, () => draft); } });
  const latestCheckpointKey = React.useRef(personal.key); latestCheckpointKey.current = personal.key;
  const [disclosure, setDisclosure] = React.useState<{ key: string; reference: AidtSavedContextReference } | null>(null);
  React.useEffect(() => { setDisclosure(null); }, [personal.key]);
  const savedContextRefs = React.useMemo(() => disclosure?.key === personal.key ? [disclosure.reference] : [], [disclosure, personal.key]);
  function sharePersonalCheckpoint(checkpoint: AidtPersonalStageCheckpoint | null) {
    if (latestCheckpointKey.current !== personal.key || latestUiScope.current !== uiScope || uiLifecycle.current.generation !== uiGeneration) return;
    if (!checkpoint) { setDisclosure(null); return; }
    if (!canWrite || !latestCanWrite.current || checkpoint.savedBy !== identity?.userId || checkpoint.threadId !== checkpointThread || checkpoint.stageId !== step?.id || !personal.load?.result.checkpoints.some(item => aidtCheckpointKey(item) === aidtCheckpointKey(checkpoint))) return;
    setDisclosure({ key: personal.key, reference: { stageNumber: checkpoint.stageId, threadId: checkpoint.threadId, artifactId: checkpoint.artifactId, expectedImmutableRevision: checkpoint.immutableRevision, includePrivateDraft: true } });
  }
  // A native resource may open here only after its project association is read back.
  const selected = tool === "design" && prototypeEntityId ? prototypeEntityId : resource && (tool === "design" || tool === "transcript") ? resource : null;
  const [access, setAccess] = React.useState<{ key: string; error: string | null; allowed: boolean } | null>(null);
  const [retry, setRetry] = React.useState(0);
  const accessKey = aidtResourceScope(identity, projectId, tool, selected, canWrite);
  React.useEffect(() => {
    if (!selected || !authenticated) return;
    let active = true;
    setAccess(null);
    void listProjectResources(projectId).then((out) => {
      if (!active) return;
      const found = out.items.some((it) => it.id === selected && it.kind === (tool === "design" ? "design" : "personal_transcription"));
      setAccess({ key: accessKey, allowed: found, error: found ? null : "该资源未关联当前项目，或你没有访问权限。" });
    }).catch((e: unknown) => { if (active) setAccess({ key: accessKey, allowed: false, error: describeProjectResourceFailure(e) }); });
    return () => { active = false; };
  }, [projectId, tool, selected, accessKey, retry, authenticated]);

  const stagesReady = shared.read?.phase === "ready";
  const isWorkshopReport = search.get("summary") === "1";
  const prerequisiteCount = isWorkshopReport ? 6 : (step?.id ?? 1) - 1;
  const [guideRefreshKey, refreshGuideProgress] = React.useReducer((value: number) => value + 1, 0);
  const reportScope = JSON.stringify([uiLifecycleKey, checkpointScope?.sessionToken, reportEntityId]);
  const reportGuideWrite = React.useRef<{ scope: string; before: number; after: number } | null>(null);
  const workflow = useAidtWorkshopProgress(projectId, checkpointScope?.sessionToken, uiLifecycleKey, shared.stages, stagesReady, prerequisiteCount, guideRefreshKey,
    isWorkshopReport && reportGuideWrite.current?.scope === reportScope ? reportGuideWrite.current : null);
  const legacyCompletion = useAidtConfirmedStages(shared.stages, stagesReady && workflow.phase === "legacy" ? uiLifecycleKey : null);
  const completedStages = workflow.current?.completed ?? legacyCompletion;
  function toChat(text: string, closePanel = true): ComposerOfferResult {
    if (!canWrite || !latestCanWrite.current || latestUiScope.current !== uiScope || uiLifecycle.current.generation !== uiGeneration || !identity || !step) return "unavailable";
    const currentThread = new URLSearchParams(window.location.search).get(reportMode ? "summaryThread" : "thread");
    const result = offerComposerDraft({ orgId: identity.currentOrgId, userId: identity.userId, projectId, threadId: currentThread }, text);
    if (result === "accepted" && closePanel && tool !== "chat") pushWorkspaceUrl(new URL(href("chat"), window.location.href), new URL(window.location.href));
    return result;
  }
  const guideStageId = reportMode ? 7 : step?.id;
  const entryMemory = JSON.stringify(["aidt-stage-entry", uiScope, guideStageId, ...["problemEntity", "problemRevision", "hmwRevision", "ideaRevision", "prototypeEntity", "prototypeRevision"].map(key => search.get(key))]);
  React.useEffect(() => {
    if (activeEntityId && guideStageId && guideStageId > 1) {
      try { sessionStorage.setItem(entryMemory, activeEntityId); } catch { /* Storage is optional. */ }
    }
  }, [entryMemory, activeEntityId, guideStageId]);

  const guideEntityId = activeEntityId ?? (reportMode ? "group-report" : undefined);
  const stageHead = step && shared.stages[step.id];
  const interviewHead = shared.stages[2];
  const reportSources = guideStageId === 7 ? shared.stages : undefined;
  const reportSourceRevisions = reportSources && [1, 2, 3, 4, 5, 6].map(id => reportSources[id]?.revision ?? null);
  const confirmationKey = JSON.stringify([uiLifecycleKey, guideStageId, guideEntityId, stageHead?.revision, interviewHead?.revision, reportSourceRevisions]);
  const [confirmedKey, setConfirmedKey] = React.useState("");
  const confirmationToken = checkpointScope?.sessionToken;
  React.useEffect(() => {
    const request = new AbortController();
    if (stageHead && guideEntityId && guideStageId) {
      void hasAidtGuideArtifact(stageHead, guideStageId, guideEntityId, interviewHead, confirmationToken, request.signal, reportSources).then(confirmed => {
        if (!request.signal.aborted) setConfirmedKey(confirmed ? confirmationKey : "");
      }).catch(() => { if (!request.signal.aborted) setConfirmedKey(""); });
    }
    return () => request.abort();
  }, [confirmationKey, stageHead, guideStageId, guideEntityId, interviewHead, confirmationToken, reportSources]);
  const artifactConfirmed = Boolean(stageHead && guideEntityId && confirmedKey === confirmationKey);
  const refreshStage = React.useRef(shared.refreshCurrentStage);
  refreshStage.current = shared.refreshCurrentStage;
  React.useEffect(() => {
    if (!guideEntityId) return;
    const onFocus = () => { void refreshStage.current(); refreshGuideProgress(); };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [guideEntityId]);
  const workshopReportHref = aidtReportChatHref(projectId, { tool: "report" });
  const progressError = shared.read?.phase === "error" || workflow.phase === "error";
  const progressErrorText = shared.read?.error ?? (workflow.phase === "error" ? "无法核对工作坊进度，请重新读取成果。" : undefined);
  if (!step && search.get("view") === "review") return <WorkshopReview projectId={projectId} stages={shared.stages}
    completed={stagesReady ? completedStages : null} reportConfirmed={workflow.current?.reportConfirmed} error={progressErrorText} retry={shared.reload} />;
  if (!step) return <div className="min-h-0 flex-1 overflow-y-auto bg-card"><AidtDashboard projectName={projectName}
    href={id => aidtHref(projectId, id)} reviewHref={aidtHref(projectId) + "?view=review"}
    drafts={currentUi.drafts} completed={completedStages} unlocked={workflow.current?.unlocked ?? (workflow.phase === "legacy" ? undefined : new Set([1]))}
    reportConfirmed={workflow.current?.reportConfirmed} reportUnlocked={workflow.current?.reportUnlocked} reportHref={workshopReportHref}
    shared={{ phase: progressError ? "error" : shared.read?.phase ?? (shared.available ? "loading" : "error"), stages: shared.stages,
      error: progressErrorText ?? (shared.available ? undefined : "登录后可读取本组已保存成果。"), reload: shared.reload }} /></div>;
  const reportEditorEntry = step.id === 6 && tool === "report" && !isWorkshopReport && !activeEntityId;
  const savedLegacyReport = reportEditorEntry && Boolean(shared.stages[6]?.content.summaryReport);
  if (shared.available && prerequisiteCount > 0 && workflow.phase !== "legacy" && (interviewCard || search.get("history") !== "1") && !savedLegacyReport) {
    const allowed = workflow.route && (isWorkshopReport ? workflow.route.reportUnlocked : workflow.route.unlocked.has(step.id));
    const missing = workflow.route && AIDT_STEPS.find(({ id }) => id <= prerequisiteCount && !workflow.route?.completed.has(id));
    if (!allowed) return <section className="flex min-h-0 flex-1 flex-col overflow-auto bg-card" data-testid="aidt-stage-access">
      <header className={workshopStyles["stage-header"]}><Link href={aidtHref(projectId)} className="inline-flex min-h-11 items-center gap-2 rounded-control px-2 text-13 transition-colors hover:bg-muted"><ArrowLeft aria-hidden size={16} />返回工作坊总览</Link>
      <h1 className="border-l border-border pl-3 text-16 font-semibold">第 {String(isWorkshopReport ? 7 : step.id).padStart(2, "0")} 步 · {isWorkshopReport ? "生成项目报告" : step.title}</h1></header>
      <div className={workshopStyles["stage-work"]}>
      {missing ? <><p>请先确认第 {missing.id} 步「{missing.title}」的成果。</p>
        <Button asChild><Link href={aidtHref(projectId, missing.id)}>前往第 {missing.id} 步</Link></Button></>
        : progressError ? <><p role="alert">{progressErrorText}</p><Button onClick={shared.reload}>重新读取成果</Button></>
        : <div role="status" className="space-y-4"><p>正在核对前序步骤的确认状态…</p><div aria-hidden="true" className="grid gap-3 sm:grid-cols-2">{[1, 2].map(id => <div key={id} className="h-28 rounded-xl border border-border bg-muted/50 motion-safe:animate-pulse" />)}</div></div>}
      </div>
    </section>;
  }
  function resourceHref(kind: ProjectResourceKind, id: string) {
    if (kind === "design") return href("design", id);
    if (kind === "personal_transcription") return href("transcript", id);
    const url = new URL(projectResourceHref(kind, id, projectId), "https://workspace.invalid");
    url.searchParams.set("aidtStep", String(step!.id));
    if (thread) url.searchParams.set("aidtThread", thread);
    if (returnRevision) url.searchParams.set("aidtReturnRevision", returnRevision);
    return `${url.pathname}${url.search}`;
  }
  function createdHref(raw: string) {
    const url = new URL(raw, "https://workspace.invalid");
    if (tool === "design") return href("design", decodeURIComponent(url.pathname.split("/").pop() ?? ""));
    url.searchParams.set("aidtStep", String(step!.id));
    if (thread) url.searchParams.set("aidtThread", thread);
    if (returnRevision) url.searchParams.set("aidtReturnRevision", returnRevision);
    return `${url.pathname}${url.search}`;
  }
  const nextStep = AIDT_STEPS.find(({ id }) => id === step.id + 1);
  function pushWorkspaceUrl(target: URL, current: URL, preserveThread = true) {
    if (preserveThread && target.searchParams.get("step") === current.searchParams.get("step") && target.searchParams.get("entity") === current.searchParams.get("entity")) {
      for (const key of ["thread", ...(target.searchParams.has("summary") ? ["summaryThread"] : [])]) {
        const value = current.searchParams.get(key);
        if (value && !target.searchParams.has(key)) target.searchParams.set(key, value);
      }
    }
    setToolsScope(null);
    // Commit same-page navigation before background Chat resolution can update the URL.
    if (target.href !== current.href) window.history.pushState(null, "", target);
  }
  function navigateWorkspace(event: React.MouseEvent<HTMLElement>) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
    if (!(link instanceof HTMLAnchorElement) || link.target || link.hasAttribute("download")) return;
    const target = new URL(link.href);
    const current = new URL(window.location.href);
    if (target.origin !== current.origin || target.pathname !== current.pathname || target.hash) return;
    event.preventDefault();
    pushWorkspaceUrl(target, current, !link.hasAttribute("data-aidt-reset-thread"));
  }
  const reportHref = search.get("history") !== "1" ? workshopReportHref : canWrite ? aidtReportChatHref(projectId, { stageThread: step.id === 6 ? thread : null, threadId: summaryThread, returnRevision }) : aidtHref(projectId, 6, { tool: "report" });
  const directoryContext = new URLSearchParams();
  for (const key of ["summary", "problemEntity", "problemRevision", "hmwRevision", "ideaRevision", "prototypeEntity", "prototypeRevision", "returnRevision", "returnEntity"]) {
    const value = search.get(key);
    if (value) directoryContext.set(key, value);
  }
  const directoryUrl = aidtHref(projectId, step.id);
  const directoryHref = directoryContext.size ? directoryUrl + "&" + directoryContext : directoryUrl;
  const entityHref = (id: string) => directoryHref + "&entity=" + encodeURIComponent(id);
  const currentStage = shared.stages[step.id];
  const brainstormFields = step.id === 4 ? currentStage?.content.draft.fields : undefined;
  const activeBrainstorm = brainstormFields && activeEntityId ? readAidtBrainstorm(brainstormFields, activeEntityId) : null;
  const candidateBrainstorm = brainstormFields && activeEntityId
    ? readAidtBrainstorms(brainstormFields).find(session => session.candidates.includes(activeEntityId)) : undefined;
  const workingBrainstorm = activeBrainstorm ?? candidateBrainstorm;
  const staleGuidedHmw = Boolean(workingBrainstorm?.guided && latestHmwStage && workingBrainstorm.source.revision !== latestHmwStage.revision);
  const staleGuidedNotice = staleGuidedHmw && <p role="status" className="text-13 text-muted-foreground">
    第 03 步已更新，本轮仍使用原 HMW。<Link href={directoryHref + "&view=directory"} className="text-primary underline">返回头脑风暴列表</Link>，可使用新版 HMW 开始一轮。
  </p>;
  const activeProblem = problemStep && activeEntityId && currentStage
    ? listAidtProblems(currentStage.content.draft).find(item => item.id === activeEntityId && !item.archived) : undefined;
  const activeTest = step.id === 6 && !reportMode && activeEntityId && currentStage
    ? readAidtTestGroups(currentStage.content.draft.fields).find(group => group.id === activeEntityId && !group.archived) : undefined;
  const definitionKind = step.id === 3 && currentStage && activeEntityId ? aidtDefinitionEntityKind(currentStage.content.draft, activeEntityId) : null;
  const expectedOutput = definitionKind === "surprise" ? "意外发现卡" : definitionKind === "persona" ? "用户画像" : definitionKind === "hmw" ? "HMW 问题卡"
    : activeInterview && isAidtObservation(activeInterview) ? "观察发现卡" : undefined;
  const entityTitle = activeInterview ? aidtInterviewTitle(activeInterview.code, activeInterview.displayName) : activeProblem?.title
    ?? (activeBrainstorm ? aidtBrainstormTitle(activeBrainstorm) : undefined)
    ?? (step.id === 3 && currentStage ? readAidtDefinitionEntities(currentStage.content.draft.fields).find(row => row.id === activeEntityId)?.title : undefined)
    ?? (step.id === 4 ? currentStage?.content.draft.ideas.find(row => row.id === activeEntityId)?.title : undefined)
    ?? entityPrototypeDraft?.fields.prototypeCardTitle ?? activeTest?.name ?? (reportMode ? "小组研究报告" : undefined);
  const hmwStage = hmwRevision === null || String(latestHmwStage?.revision) === hmwRevision
    ? latestHmwStage : historicalHmw?.scope === hmwScope ? historicalHmw.stage : undefined;
  const selectedHmw = hmwStage && readAidtDefinitionSelection(hmwStage.content.draft.fields);
  const ideaHandoff = {
    hmw: selectedHmw && hmwStage ? { revision: hmwStage.revision, ...selectedHmw } : undefined,
    savedRevision: shared.stages[4]?.revision,
    matchesServer: shared.matchesServer && Boolean(completedStages?.has(4)),
    nextHref: aidtHref(projectId, 5) + (shared.stages[4] ? "&ideaRevision=" + shared.stages[4].revision : ""),
  };
  const stageFinished = Boolean(completedStages?.has(step.id));
  const prototypeHandoff = step.id === 5 && currentStage ? readAidtConfirmedPrototypeHandoff(currentStage.content.draft) : null;
  const nextStageHref = !stageFinished || !currentStage || reportMode ? null
    : step.id === 1
      ? currentStage.content.draft.fields.problemHandoffEntity
        ? aidtHref(projectId, 2) + "&" + new URLSearchParams({ problemEntity: currentStage.content.draft.fields.problemHandoffEntity, problemRevision: String(currentStage.revision) })
        : aidtHref(projectId, 2)
      : step.id === 3 ? aidtHref(projectId, 4) + "&hmwRevision=" + currentStage.revision
      : step.id === 4 ? aidtHref(projectId, 5) + "&ideaRevision=" + currentStage.revision
      : step.id === 5 ? prototypeHandoff ? aidtHref(projectId, 6) + "&" + new URLSearchParams({ prototypeEntity: prototypeHandoff.id, prototypeRevision: String(currentStage.revision) }) : null
      : step.id === 6 ? reportHref : aidtHref(projectId, 3);
  const advance = nextStageHref ? <Button asChild size="sm" variant="primary"><Link href={nextStageHref} data-testid="aidt-stage-next">{step.id === 6 ? "进入小组报告" : "进入下一步"}</Link></Button> : null;
  const definitionProps = {
    projectId, draft: currentUi.drafts[3]!, update: (mutate: (draft: AidtUiStageDraft) => AidtUiStageDraft) => updateStage(3, mutate),
    readOnly: !canWrite, availableCards: shared.stages[2]?.content.draft.discoveryCards ?? [],
    availableCardsRevision: shared.stages[2]?.revision, discoveryCardFields: shared.stages[2]?.content.draft.fields,
    definitionRevision: shared.stages[3]?.revision,
  };
  const prototypeWorkflow = { ideas: shared.stages[4], savedPrototype: shared.stages[5], matchesServer: shared.matchesServer };
  const savedPrototypeEntity = step.id === 5 && activeEntityId && prototypeWorkflow.savedPrototype
    ? readAidtPrototypeEntityDraft(prototypeWorkflow.savedPrototype.content.draft, activeEntityId) : null;
  const savedPrototypeInput = savedPrototypeEntity ? readAidtPrototypeInputSelection(savedPrototypeEntity) : null;
  const prototypeIntakeAvailable = !search.has("textRevision") && tool !== "design" && savedPrototypeEntity?.fields.prototypeArchived !== "true"
    && Boolean(savedPrototypeInput?.brainstormId && savedPrototypeInput.revision === prototypeWorkflow.ideas?.revision);
  const showStageInput = canWrite && (activeEntityId || search.get("history") !== "1") && (step.id !== 5 || prototypeIntakeAvailable);
  const roundNavigation = <AidtRoundNavigation projectId={projectId} stageNumber={step.id} draft={currentUi.drafts[step.id]!}
    savedRound={shared.stages[6]} matchesServer={shared.matchesServer} returnRevision={returnRevision} returnEntity={search.get("returnEntity")}
    sessionToken={checkpointScope?.sessionToken ?? null} testEntityId={step.id === 6 ? activeEntityId ?? undefined : undefined} />;
  if (!activeEntityId && !candidateKind && search.get("history") !== "1" && !reportEditorEntry) {
    const draft = currentUi.drafts[step.id]!;
    const update = (mutate: (old: AidtUiStageDraft) => AidtUiStageDraft) => {
      updateStage(step.id, mutate);
      requestEntitySave();
    };
    const hasSummary = step.id === 6 && search.get("summary") === "1";
    const savedDraft = currentStage?.content.draft;
    if (problemStep && search.get("view") !== "problems" && shared.read?.phase === "ready") {
      return <AidtProblemEntry key={uiScope} draft={savedDraft} save={shared.saveDraft} canWrite={canWrite} directoryHref={directoryHref + "&view=problems"} />;
    }
    if (!problemStep && !returnRevision && search.get("view") !== "directory" && shared.read?.phase === "ready") {
      const ids = stageEntryIds(hasSummary ? 7 : step.id, savedDraft);
      let last: string | null = null;
      try { last = sessionStorage.getItem(entryMemory); } catch { /* Use the saved stage instead. */ }
      const entry = last && ids.includes(last) ? last : !directoryContext.size || hasSummary ? ids[0] : undefined;
      if (entry) return <AidtStageEntry href={entityHref(entry)} />;
    }
    const showEntryCanvas = !problemStep && search.get("view") !== "directory" && !returnRevision;
    const openCreated = (id: string) => {
      const current = new URL(window.location.href);
      pushWorkspaceUrl(new URL(entityHref(id), current), current, false);
    };
    const problemStage = step.id === 2 ? shared.interviewSource : undefined;
    const createAndOpen = async (id: string, change: (old: AidtUiStageDraft) => AidtUiStageDraft) => {
      // The directory checks the observed stage-one head. Each card keeps its selected topic revision.
      if (!await shared.saveDraft(change, problemStage?.revision)) return false;
      openCreated(id);
      return true;
    };
    const activities = <div className="space-y-5">
        <WorkshopFacilitator stage={hasSummary ? 7 : step.id} />
        {returnRevision && step.id < 6 && shared.read?.phase === "ready" && roundNavigation}
        {shared.read?.phase === "error"
          ? <div role="alert" className="space-y-2"><p>小组产物读取失败。</p><Button variant="outline" onClick={shared.reload}>重试</Button></div>
          : shared.read?.phase !== "ready" && <p role="status">正在读取小组产物…</p>}
        {shared.read?.phase === "ready" && (hasSummary
          ? <AidtReportDirectory stage={shared.stages[6]} href={entityHref} />
          : <AidtEntityCardDirectory key={shared.writeKey} draft={savedDraft ?? draft}>
          {step.id === 1 ? <AidtProblemDirectory key={`problems:${shared.writeKey}`} draft={savedDraft ?? emptyAidtUiDrafts()[1]!} href={entityHref} onCreated={openCreated} controller={shared} readOnly={!canWrite} />
          : step.id === 2 ? <>
              <AidtInterviewWorkspace projectId={projectId} draft={draft} update={update} readOnly={!canWrite} entityId={null}
                problemStage={problemStage ?? null} createError={shared.write.error}
                problemEntityId={search.get("problemEntity") ?? undefined}
                problemRevision={search.has("problemRevision") ? Number(search.get("problemRevision")) : undefined}
                savedIds={new Set(readAidtInterviews(savedDraft?.fields ?? {}).map(record => record.id))}
                onCreate={createAndOpen} onOpen={id => {
                  if (savedDraft && readAidtInterviews(savedDraft.fields).some(record => record.id === id)) router.push(entityHref(id));
                }} />
            </>
          : step.id === 3 ? <>
              <AidtDefinitionDirectory projectId={projectId} draft={draft} savedDraft={savedDraft} update={update} readOnly={!canWrite} nativeChat onCreate={createAndOpen} requestSave={requestEntitySave}
                candidateHref={kind => aidtHref(projectId, 3) + "&candidate=" + kind}
                availableCards={shared.stages[2]?.content.draft.discoveryCards ?? []} availableCardsRevision={shared.stages[2]?.revision}
                discoveryCardFields={shared.stages[2]?.content.draft.fields} entityHref={entityHref} />
            </>
          : step.id === 4 ? <>
              <AidtBrainstormDirectory definition={hmwStage} currentDefinition={latestHmwStage ?? null} draft={savedDraft ?? draft} readOnly={!canWrite}
                href={entityHref} onOpen={openCreated} saveDraft={shared.saveDraft} />
              <AidtIdeaDirectory initialSource={ideaHandoff.hmw} sources={hmwStage ? readAidtDefinition(hmwStage.content.draft.fields).hmws.filter(item => item.confirmed && !item.archived && item.text.trim()).map(item => ({ revision: hmwStage.revision, id: item.id, text: item.text })) : []} draft={draft} saved={savedDraft} href={entityHref} onCreated={openCreated} update={update} readOnly={!canWrite} saveDraft={shared.saveDraft} />
            </>
          : step.id === 5 ? <AidtPrototypeDirectory sourceIdeas={shared.stages[4]} onCreated={openCreated} projectId={projectId} canWrite={canWrite} ideaRevision={ideaRevision} draft={savedDraft ?? draft} saveDraft={shared.saveDraft} mutationBusy={shared.write.phase === "saving" || shared.needsBaseReview} />
          : <AidtTestGroupDirectory onCreate={createAndOpen} projectId={projectId} draft={draft} savedDraft={savedDraft} update={update} readOnly={!canWrite}
              canSave={shared.canSave} save={shared.saveCurrent} automaticSave previousPrototype={shared.stages[5]?.content.draft}
              previousPrototypeRevision={shared.stages[5]?.revision} prototypeRevision={search.get("prototypeRevision")}
              prototypeEntity={search.get("prototypeEntity")} readPrototypeEntity={readAidtPrototypeEntityDraft}
              prototypeEntities={listAidtConfirmedPrototypeEntities(currentUi.drafts[5]!)} />}
          </AidtEntityCardDirectory>)}
        {!canWrite ? null : (shared.write.phase === "error" || shared.write.phase === "conflict" || shared.needsBaseReview) && (
          <AidtSharedStagePanel stageNumber={step.id} controller={shared} readOnly={false} showSave={false} onSourceChange={requestEntitySave} />
        )}
      </div>;
    return <section className="flex min-h-0 flex-1 flex-col overflow-auto bg-card" data-testid="aidt-step-entity-directory">
      <header className={workshopStyles["stage-header"]}>
        <Link href={aidtHref(projectId)} className="inline-flex min-h-11 items-center gap-2 rounded-control px-2 py-1 text-13 text-muted-foreground transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"><ArrowLeft aria-hidden size={16} />返回工作坊总览</Link>
        <h1 className="border-l border-border pl-3 text-16 font-semibold">{hasSummary ? "第 07 步 · 生成项目报告" : `第 ${String(step.id).padStart(2, "0")} 步 · ${step.title}`}</h1>
        {!hasSummary && advance}
        <WorkshopShareStep key={directoryHref} href={directoryHref} />
      </header>
      {showEntryCanvas
          ? <AidtCardLayout stage={hasSummary ? 7 : step.id} title="本步产物" artifact={null}>
              <div className="min-h-0 flex-1 overflow-y-auto">{activities}</div>
            </AidtCardLayout>
          : <div className={workshopStyles["stage-work"]}><div className={workshopStyles["stage-work-inner"]}>{activities}</div></div>}
    </section>;
  }
  const sharedProblem = shared.available && (shared.read?.phase === "error" || shared.write.phase === "error" || shared.write.phase === "conflict");

  const interviewScope = JSON.stringify([uiLifecycleKey, activeInterview?.id]);
  const updateInterview = (mutate: (old: AidtUiStageDraft) => AidtUiStageDraft) => {
    if (!activeInterview || !canWrite || shared.read?.phase !== "ready") return;
    setInterviewEditScope(interviewScope);
    updateStage(2, old => isAidtInterviewArchived(old.fields, activeInterview.id) ? old : mutate(old));
  };
  async function generateGuideArtifact(state: AidtGuideState, signal?: AbortSignal) {
    if (!checkpointScope || !canWrite || !step || !guideEntityId || !guideStageId || state.phase !== "ready" || state.stageId !== guideStageId)
      throw new Error("请先补齐本卡的信息。");
    const token = checkpointScope.sessionToken;
    const { stage } = await readAidtStage(projectId, step.id, token, signal);
    signal?.throwIfAborted();
    if (!stage || stage.revision !== state.artifactRevision) {
      await shared.refreshCurrentStage();
      throw new Error("小组内容已更新，请核对最新对话后确认。");
    }
    try {
      if (guideStageId === 6 || guideStageId === 7) {
        await saveGuideTestOrReport(stage, shared.stages, guideStageId, guideEntityId, state, token, signal);
      } else {
        const draft = await confirmAidtGuideArtifact(stage, guideEntityId, state, token, interviewHead, signal);
        signal?.throwIfAborted();
        await saveAidtStage({ projectId, stageId: step.id, expectedRevision: stage.revision, operationId: crypto.randomUUID(),
          content: { schemaVersion: 1, draft: StageDraft.parse(draft) }, sourceStageRevisions: stage.sourceStageRevisions }, token, signal);
      }
      await shared.refreshCurrentStage({ fallbackToReload: false, afterGuideWrite: guideStageId === 5 });
      signal?.throwIfAborted();
      refreshGuideProgress();
    } catch (error) {
      if (error instanceof ApiError) {
        await shared.refreshCurrentStage();
        throw new Error(error.reasonCode === "AIDT_STAGE_PREREQUISITE" ? interviewCard ? "请在对话中核对授权、原件与摘录，然后重新确认发现卡。" : "请在步骤工具中核对所需的来源、授权和本轮材料，再确认产物。"
          : error.status === 409 ? "小组内容已更新，请核对最新版本后重试。" : "本次确认未能核实，请重新读取本步材料。");
      }
      throw error;
    }
  }
  async function confirmGuideVerification(state: AidtGuideState, signal: AbortSignal) {
    if (!checkpointScope || !canWrite || guideStageId !== 5 || !guideEntityId) throw new Error("当前卡片不能确认验证问题。");
    const token = checkpointScope.sessionToken;
    const { stage } = await readAidtStage(projectId, 5, token, signal);
    signal.throwIfAborted();
    if (!stage) throw new Error("请先重新读取当前原型卡片。");
    const draft = confirmAidtGuideVerification(stage, guideEntityId, state);
    await saveAidtStage({ projectId, stageId: 5, expectedRevision: stage.revision, operationId: crypto.randomUUID(),
      content: { schemaVersion: 1, draft: StageDraft.parse(draft) }, sourceStageRevisions: stage.sourceStageRevisions }, token, signal);
    await shared.refreshCurrentStage({ fallbackToReload: false, afterGuideWrite: true });
    signal.throwIfAborted();
    refreshGuideProgress();
  }
  const guidePrototype = guideStageId === 5 && guideEntityId && stageHead ? readAidtPrototypeEntityDraft(stageHead.content.draft, guideEntityId) : null;
  const studioBasis = guidePrototype && readAidtPrototypeTextConfirmation(guidePrototype);
  async function confirmGuideTestMaterials(state: AidtGuideState, signal: AbortSignal) {
    if (!checkpointScope || !canWrite || guideStageId !== 6 || !guideEntityId) throw new Error("当前卡片不能确认测试材料。");
    const token = checkpointScope.sessionToken;
    const { stage } = await readAidtStage(projectId, 6, token, signal);
    signal.throwIfAborted();
    if (!stage) throw new Error("请先重新读取当前测试卡片。");
    const draft = confirmAidtGuideTestMaterials(stage, guideEntityId, state);
    await saveAidtStage({ projectId, stageId: 6, expectedRevision: stage.revision, operationId: crypto.randomUUID(),
      content: { schemaVersion: 1, draft: StageDraft.parse(draft) }, sourceStageRevisions: stage.sourceStageRevisions }, token, signal);
    await shared.refreshCurrentStage({ fallbackToReload: false });
    signal.throwIfAborted();
    refreshGuideProgress();
  }
  const guide = guideEntityId && checkpointScope && guideStageId && (interviewCard || search.get("history") !== "1")
    && (guideStageId !== 5 || prototypeIntakeAvailable) ?
    <><AidtFieldGuide projectId={projectId} stageId={guideStageId} entityId={guideEntityId} entityTitle={entityTitle} expectedOutput={expectedOutput}
      sessionToken={checkpointScope.sessionToken} readOnly={!canWrite || Boolean(activeInterview && isAidtInterviewArchived(currentUi.drafts[2]!.fields, activeInterview.id))} artifactRevision={currentStage?.revision}
      interviewMaterials={interviewCard && activeInterview && currentStage ? { projectId, entityId: activeInterview.id,
        sessionToken: checkpointScope.sessionToken, draft: currentStage.content.draft, readOnly: !canWrite || isAidtInterviewArchived(currentStage.content.draft.fields, activeInterview.id),
        saveDraft: shared.saveDraft } : undefined}
      artifactConfirmed={artifactConfirmed} onGenerate={generateGuideArtifact}
      verificationConfirmed={guideStageId === 5 ? Boolean(guidePrototype && isVerificationQuestionConfirmed(guidePrototype)) : undefined}
      onConfirmVerification={guideStageId === 5 ? confirmGuideVerification : undefined}
      workshopHref={guideStageId === 5 ? href("chat") + "&history=1" : undefined}
      testMaterialsConfirmed={guideStageId === 6 ? Boolean(activeTest && stageHead && hasAidtTestMaterials(stageHead.content.draft, activeTest, activeTest.task)) : undefined}
      onConfirmTestMaterials={guideStageId === 6 ? confirmGuideTestMaterials : undefined}
      onArtifactChanged={write => {
        if (guideStageId === 7 && write && write.after === write.before + 1) {
          const previous = reportGuideWrite.current;
          reportGuideWrite.current = { scope: reportScope, before: previous?.scope === reportScope && previous.after === write.before ? previous.before : write.before, after: write.after };
        }
        void shared.refreshCurrentStage({ afterGuideWrite: Boolean(write) && guideStageId === 5 });
      }} onProgressChanged={refreshGuideProgress} />
      {guideStageId === 5 && canWrite && prototypeIntakeAvailable && <AidtPrototypeImage
        key={guideEntityId} projectId={projectId} designId={guideEntityId} textConfirmation={studioBasis}
        materials={readAidtGuideMaterials(stageHead, 5, guideEntityId)} questionConfirmation={guidePrototype?.fields.verificationQuestionConfirmation}
        onSketchSaved={async image => {
          const saved = await shared.saveDraft(old => {
            const updated = updateAidtPrototypeEntityDraft(old, guideEntityId, current => {
              const withImage = updateAidtPrototypeReference(current, image);
              return {...withImage, fields:{...withImage.fields, studioSelectedVersion:image.versionId}};
            });
            const confirmed = confirmAidtPrototypeEntityHandoff(updated, guideEntityId);
            if (confirmed === updated) throw new Error("请核对原型用途、展示图说明与入选方案。");
            return confirmed;
          });
          if (!saved) throw new Error("小组原型版本尚未保存。");
        }}
        onSaved={async (image, basis, metadata) => {
          const ok = await shared.saveDraft(old => updateAidtPrototypeEntityDraft(old, guideEntityId, current => {
            const bound = bindAidtPrototypeTextOutput(current, projectId, guideEntityId, image.versionId, basis, metadata);
            if (bound === current) throw new Error("原型图稿已更新，请重新核对。");
            return updateAidtPrototypeReference(bound, image);
          }));
          if (!ok) throw new Error("原型版本尚未保存到小组。");
        }} />}
    </> : undefined;
  const toolContent = <div className="space-y-4 p-4" data-testid="aidt-tool-panel">
    {tool === "outcome" && !problemStep && !activeEntityId && <AidtSharedStagePanel key={shared.writeKey} stageNumber={step.id} controller={shared} readOnly={!canWrite} />}
    {tool === "outcome" && step.id === 5 && activeEntityId && sharedProblem && <AidtSharedStagePanel key={shared.writeKey} stageNumber={5} controller={shared} readOnly={!canWrite} showSave={false}
      entityPreview={savedPrototypeEntity ? aidtUiStageSummary(5, savedPrototypeEntity) : ""} />}
        {(tool === "sources" || tool === "transcript" || tool === "record") && <AidtEvidenceGuide />}
        {tool === "outcome" ? <>
          {prototypeEntityId ? <AidtPrototypeEntityOutput key={prototypeEntityId} projectId={projectId} designId={prototypeEntityId} ideaRevision={ideaRevision} returnContext={returnRevision && search.get("returnEntity") ? { revision: returnRevision, entityId: search.get("returnEntity")! } : undefined} stageDraft={activeEntityId && currentStage ? currentStage.content.draft : prototypeDraft} update={mutate => updateStage(5, mutate)} workflow={activeEntityId ? { ...prototypeWorkflow, matchesServer: true } : prototypeWorkflow} presentationOnly={Boolean(activeEntityId)} readOnly={!canWrite} /> : <>
          {problemStep ? <AidtProblemWorkspace projectId={projectId} draft={problemDraft} revision={savedProblemStage?.revision} confirmed={Boolean(problemDraft.fields.roundCompletion && problemDraft.fields.problemReflectionConfirmed === "true")} /> : <AidtStageOutput savedStage={shared.stages[step.id]} key={`${uiScope}:${step.id}:${activeEntityId ?? ""}`} entityId={step.id === 2 ? activeEntityId : undefined} ideaEntityId={step.id === 4 ? activeEntityId : undefined} ideaHandoff={step.id === 4 ? ideaHandoff : undefined} activeTestEntityId={step.id === 6 ? activeEntityId : undefined} readTestPrototypeEntity={readAidtPrototypeEntityDraft} projectId={projectId} thread={checkpointThread} step={step} draft={activeEntityId && currentStage ? currentStage.content.draft : currentUi.drafts[step.id]!} availableCards={shared.stages[2]?.content.draft.discoveryCards ?? []} availableCardsRevision={shared.stages[2]?.revision} discoveryCardFields={shared.stages[2]?.content.draft.fields} activeDefinitionEntityId={step.id === 3 ? activeEntityId : null} previousPrototype={shared.stages[5]?.content.draft} previousPrototypeRevision={shared.stages[5]?.revision} update={(mutate) => updateStage(step.id, mutate)} readOnly={!canWrite} toolHref={(key) => href(key as Tool)} toChat={toChat} />}
          {(!activeEntityId && !problemStep) && <AidtRoundCompletion key={shared.writeKey} projectId={projectId} step={step} draft={currentUi.drafts[step.id]!} controller={shared} readOnly={!canWrite} onConfirm={record => updateStage(step.id, old => ({ ...old, fields: { ...old.fields, roundCompletion: record } }))} nextHref={activeEntityId ? nextStageHref : nextStep ? aidtHref(projectId, nextStep.id) : reportHref} />}
          </>}
          {(!activeEntityId || Boolean(returnRevision)) && roundNavigation}
          {!activeEntityId && step.id === 6 && <AidtNextRound draft={currentUi.drafts[6]!} savedRevision={shared.stages[6]?.revision} matchesServer={shared.matchesServer} readOnly={!canWrite} onStart={() => updateStage(6, resetAidtTestRound)} />}
          {!activeEntityId && <details className="mt-4 border-t border-border pt-3 text-12" onToggle={event => setHistoryScope(event.currentTarget.open ? `${uiLifecycleKey}:${step.id}` : null)} data-testid="aidt-history-disclosure"><summary className="cursor-pointer font-medium">查看本步历史版本</summary>{historyScope === `${uiLifecycleKey}:${step.id}` && <AidtStageHistory projectId={projectId} stageId={step.id} sessionToken={checkpointScope?.sessionToken ?? null} currentRevision={shared.stages[step.id]?.revision} />}</details>}
          {!problemStep && !activeEntityId && <AidtStageJourney key={`journey:${uiScope}:${step.id}`} stageNumber={step.id}
          inputText={step.id > 1 ? (shared.previousStage ? `上一步参考资料 · V${shared.previousStage.revision}\n${aidtUiStageSummary(shared.previousStage.stageId, shared.previousStage.content.draft) || "成果详情可在资料中查看。"}` : "尚无上一步参考资料。") : "先记录本组自己的观察、问题、人群与场景。聊天内容由学生主动整理进成果。"}
          currentOutput={aidtUiStageSummary(step.id, currentUi.drafts[step.id]!)} checkpoints={currentUi.checkpoints[step.id] ?? []}
          onKeepCheckpoint={() => keepCheckpoint(step.id)} readOnly={!canWrite}
          reportNote="原生报告当前整理本页最新草稿；这里的对照记录未自动写入共享报告。" />}
</>
        : tool === "context" ? <><AidtStageBridge key={`${uiScope}:${step.id}`} projectId={projectId} stageNumber={step.id} drafts={currentUi.drafts} discoveryCardsRevision={shared.stages[2] && aidtSharedDraftSignature(currentUi.drafts[2]!) === aidtSharedDraftSignature(shared.stages[2].content.draft) ? shared.stages[2].revision : undefined} toChat={toChat} readOnly={!canWrite} /><AidtMaterials key={uiScope} projectId={projectId} stageNumber={step.id} thread={thread} returnRevision={returnRevision} /></>
        : tool === "report" ? <AidtReportPreview reviewView={reportReview} initialPreview={reportMode} key={reportDraftKey + uiScope} reportEntityId={reportEntityId} drafts={currentUi.drafts} discoveryCardsRevision={shared.stages[2] && aidtSharedDraftSignature(currentUi.drafts[2]!) === aidtSharedDraftSignature(shared.stages[2].content.draft) ? shared.stages[2].revision : undefined} text={currentUi.reports[reportDraftKey]?.text ?? null} sourceRevision={currentUi.reports[reportDraftKey]?.sourceRevision ?? currentUi.revision} revision={currentUi.revision} onChange={(text) => changeReport(text)} regenerate={() => changeReport()} readOnly={!canWrite} toChat={toChat} shared={shared.report} onOpenSummary={() => router.push(aidtReportChatHref(projectId, { threadId: summaryThread, stageThread: thread, entityId: reportEntityId, returnRevision }))} summaryThread={reportMode ? summaryThread : null} historyScope={checkpointScope ? { ...checkpointScope, lifecycleKey: uiLifecycleKey } : undefined} />
        : tool === "sources" ? <ProjectEvidenceSection key={uiScope} projectId={projectId} />
        : tool === "record" ? canWrite ? <div data-testid="aidt-native-recording"><p className="px-4 text-12 text-muted-foreground">个人录音笔记只用于自己的思考。不得借此绕过项目访谈的参与者同意校验；项目访谈同意采集入口尚未集成。</p><Transcription key={uiScope} uiState="default" projectId={projectId} /></div> : null
        : selected ? !authenticated ? <p role="status" className="p-4 text-12 text-muted-foreground">登录后可查看关联资源。</p> : access?.key !== accessKey ? loading() : access.error ? <div role="alert" data-testid="aidt-resource-error" className="p-4"><p>{access.error}</p><Button variant="outline" onClick={() => setRetry((n) => n + 1)}>重试</Button></div>
          : access.allowed && canWrite ? tool === "design" ? !designAllowed ? <div className="space-y-3 p-4 text-13" data-testid="aidt-design-question-required"><p>{prototypeGate.reason}</p><Button asChild variant="outline"><Link href={href("outcome")}>回到验证问题卡</Link></Button><p className="text-12 text-muted-foreground">原有设计资料仍保留，可在项目资料中查看。本教学入口在学生确认问题后继续原型制作。</p></div> : <Design key={`${uiLifecycleKey}:${step.id}:${selected}`} projectId={selected} teachingProjectId={projectId} stageId={step.id} lifecycleKey={uiLifecycleKey} sessionToken={checkpointScope?.sessionToken ?? null} returnRevision={returnRevision} returnEntity={search.get("returnEntity")} prototypeEntityId={prototypeEntityId} onBack={() => router.push(href(prototypeEntityId ? "outcome" : "design"))} onNextDesign={() => router.push(href("design"))} /> : <Transcription key={selected} uiState="default" projectId={projectId} initialSessionId={selected} />
          : <p className="p-4 text-12 text-muted-foreground">项目只读，请返回资料列表查看资源摘要。</p>
        : tool === "design" && !designAllowed ? <div className="space-y-3 p-4 text-13" data-testid="aidt-design-question-required"><p>{prototypeGate.reason}</p><Button asChild variant="outline"><Link href={href("outcome")}>回到验证问题卡</Link></Button><p className="text-12 text-muted-foreground">原有设计资料仍保留，可在项目资料中查看。本教学入口在学生确认问题后继续原型制作。</p></div>
        : <ProjectResourceSection contained key={`${uiScope}:${tool}`} projectId={projectId} kind={tool as ProjectResearchSub} canWrite={canWrite} resourceHref={resourceHref} transformCreateHref={createdHref} />}
  </div>;
  const workspaceTools = <>
    {!activeEntityId && <nav className="flex shrink-0 flex-wrap items-center gap-1 border-b border-border-subtle p-3" aria-label="学习工具">
      <Button asChild size="sm" variant={tool === "outcome" ? "secondary" : "ghost"}><Link href={href(isEntityReport ? "report" : "outcome")} data-testid="aidt-open-output">{problemStep ? "问题与依据" : "成果"}</Link></Button>
      {!activeEntityId && <Button asChild size="sm" variant={tool === "context" ? "secondary" : "ghost"}><Link href={href("context")}>资料</Link></Button>}
      {!activeEntityId && <DropdownMenu open={toolsScope === `${uiLifecycleKey}:${step.id}`} onOpenChange={open => setToolsScope(open ? `${uiLifecycleKey}:${step.id}` : null)}><DropdownMenuTrigger asChild><Button size="sm" variant="ghost" data-testid="aidt-tools">更多工具</Button></DropdownMenuTrigger><DropdownMenuContent align="end">{allowed.filter(key => !["chat", "outcome", "context"].includes(key) && (canWrite || key !== "record")).map(key => <DropdownMenuItem asChild key={key}><Link href={key === "report" ? aidtReportChatHref(projectId, {tool:"report",stageThread:thread,threadId:summaryThread,entityId:reportEntityId,returnRevision}) : href(key)}>{TOOLS[key]}</Link></DropdownMenuItem>)}</DropdownMenuContent></DropdownMenu>}
    </nav>}
    {tool !== "chat" && toolContent}
    {tool === "context" && <div className="space-y-4 border-t border-border-subtle p-4">
      <details className="text-12"><summary className="cursor-pointer text-muted-foreground">已保存成果与引用</summary><div ref={setReferencePanel} className="empty:hidden" /><AidtArtifactShelf key={uiLifecycleKey} stages={shared.stages} stageId={step.id} projectId={projectId} sessionToken={checkpointScope?.sessionToken ?? null} phase={shared.read?.phase ?? (shared.available ? "loading" : "error")} retry={shared.available ? shared.reload : undefined} onReference={canWrite && !reportMode ? version => toChat(`我想参考第 ${version.stageId} 步已保存成果 V${version.revision}。以下是小组记录，请协助核对：\n${aidtUiStageSummary(version.stageId, version.content.draft)}`) : undefined} /></details>
      <details className="text-12"><summary className="cursor-pointer text-muted-foreground">个人保存记录</summary><AidtPersonalCheckpointPanel key={personal.key} stageNumber={step.id} controller={personal} readOnly={!canWrite} onShare={sharePersonalCheckpoint} sharedCheckpointKey={savedContextRefs[0] ? JSON.stringify([savedContextRefs[0].artifactId, savedContextRefs[0].expectedImmutableRevision]) : undefined} /></details>
    </div>}
  </>;
  const handoffStage = shared.previousStage;
  const pinnedHandoffRevision = sourceProblem?.revision
    ?? (handoffStage && shared.sourceStageRevisions.find(source => source.stageId === handoffStage.stageId)?.revision);
  const showHandoff = tool === "chat" && !reportMode && handoffStage
    && workflow.route?.completed.has(handoffStage.stageId)
    && (pinnedHandoffRevision === undefined || pinnedHandoffRevision === handoffStage.revision)
    && !staleGuidedHmw;
  const showLeftTools = !guideEntityId || tool === "design";
  const leftToolActive = showLeftTools && tool !== "chat";
  const confirmedOutput = stagesReady && guideStageId && guideEntityId && currentStage
    && (artifactConfirmed || hasAidtPreparationOutput(currentStage, guideStageId, guideEntityId))
    ? <AidtCardArtifact canEdit={canWrite} step={guideStageId} stage={currentStage} entityId={guideEntityId} interviewStage={interviewHead} /> : null;
  return <section className={`flex min-h-0 flex-1 flex-col ${isProjectMemberChatEnabled() ? "pb-12 md:pb-0" : ""}`} data-testid="aidt-workspace" onClickCapture={navigateWorkspace}>
    <div className={problemStep || activeEntityId ? "flex min-h-0 flex-1 flex-col" : "flex min-h-0 flex-1 flex-col xl:flex-row xl:gap-3 xl:p-3"}>
      <div className={problemStep || activeEntityId ? workshopStyles["stage-header"] : "shrink-0 px-3 xl:w-44 xl:px-0"}>
        <div className="hidden items-center gap-3 lg:flex"><AidtSheetBrand /><div><strong>AIDT 七步工作坊</strong>{projectName && <p className="text-12 text-muted-foreground">{projectName}</p>}</div></div>
        <Link href={activeEntityId ? (directoryHref + (problemStep ? "&view=problems" : "&view=directory")) : aidtHref(projectId)} className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-control px-2 py-1 text-13 text-muted-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><ArrowLeft aria-hidden className="h-3.5 w-3.5" />{activeInterview ? "返回访谈列表" : activeEntityId ? problemStep ? "返回问题列表" : "返回产物列表" : "项目总览"}</Link>
        {problemStep || activeEntityId ? <div className="min-w-0 border-l border-border-subtle pl-3">
          <p className="break-words text-14 font-semibold">{reportMode ? "第 07 步 · 生成项目报告" : `第 ${String(step.id).padStart(2, "0")} 步 · ${step.title}`}</p>
        </div>
          : <AidtStageNavigation stageNumber={step.id} href={id => aidtHref(projectId, id) + (search.get("history") === "1" ? "&history=1" : "")} reportHref={reportHref} reportActive={tool === "report" || reportMode} completed={completedStages} />}
        {activeEntityId && artifactConfirmed && currentStage && <>
          {guide && reportMode && reportHistoryScope && <AidtReportVersions scope={reportHistoryScope} confirmedRevision={shared.report.confirmedAtRevision ?? undefined} reportEntityId={reportEntityId} />}
          {reportMode ? <Button asChild size="sm" variant="primary"><Link href={aidtHref(projectId) + "?view=review"}>回顾工作坊成果</Link></Button> : advance}
        </>}

        {(problemStep || activeEntityId) && <nav aria-label="工作坊导航" className={workshopStyles.navigation}>
          <Link href="/aidt">小组大厅</Link>
          {activeEntityId && <Link href={aidtHref(projectId)}>项目总览</Link>}
          <Link href={aidtHref(projectId) + "?view=review"}>成果回顾</Link>
          <a href={`/aidt/academy/index.html?project=${encodeURIComponent(projectId)}`}>📚 学习中心</a>
        </nav>}
        {activeEntityId && <div ref={setThreadShareTarget} className="ml-2 flex shrink-0 items-center" />}
      </div>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className={canWrite ? "sr-only" : "flex shrink-0 flex-wrap items-center justify-between gap-2 px-3 py-2"} data-testid="aidt-workspace-toolbar"><h1 className="text-16 font-semibold">{reportMode || tool === "report" ? "小组报告" : activeProblem?.title ?? step.title}</h1>{!canWrite && <>{!guideEntityId && <Button asChild size="sm" variant="ghost"><Link href={href("outcome")}>查看成果</Link></Button>}<p role="status" className="w-full text-12 text-muted-foreground" data-testid="aidt-readonly">当前项目只读，可查看已关联资料。</p></>}</header>
        {tool !== "outcome" && tool !== "report" && sharedProblem && <div role="alert" className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border px-4 py-2 text-12" data-testid="aidt-shared-chat-alert"><span>{shared.read?.phase === "error" ? "本步成果读取失败。" : shared.write.phase === "conflict" ? "本步成果有版本冲突，本页修改仍保留。" : "本步成果保存尚未确认，本页修改仍保留。"}</span><Link className="text-primary underline" href={href("outcome")}>进入成果核对</Link>{shared.read?.phase === "error" && <Button size="sm" variant="outline" onClick={shared.reload}>重试读取</Button>}</div>}
        {activeEntityId && !reportMode && ((step.id < 6 && returnRevision && tool !== "outcome") ||
          (step.id === 6 && currentUi.drafts[6]!.fields.reflectionTestEntityId === activeEntityId)) &&
          <div className="max-h-[35vh] shrink-0 overflow-y-auto px-4 py-2">{roundNavigation}</div>}
        {syntheticInterview && activeInterview && interviewReadback.failed && <p role="alert" className="px-4 text-12">访谈产物暂未同步。<Button size="xs" variant="ghost" onClick={interviewReadback.retry}>重试同步</Button></p>}
        {syntheticInterview && activeInterview && canWrite && <AidtInterviewSaveState key={interviewScope} controller={shared} editPending={interviewEditScope === interviewScope} signature={aidtSharedDraftSignature(currentUi.drafts[2]!)} />}
        <div className="flex min-h-0 flex-1 overflow-hidden">
          <AidtAssistantPanel open fullPage flush={Boolean(activeEntityId)} onClose={() => undefined}>
            <ChatPhotoUploadSlot.Provider value={photoSlot}><AidtCardLayout key={threadResolutionScope} stage={guideStageId ?? step.id} title={step.id === 2 ? "访谈产物" : "本步产物"} expectedOutput={expectedOutput} artifact={confirmedOutput}>
              <WorkshopFacilitator timer={activeEntityId && checkpointScope?.sessionToken && !reportMode && (interviewCard && activeInterview?.kind !== "observation" ? <button type="submit" form={"aidt-interview-record-" + activeEntityId} disabled={!canWrite || !activeInterview?.guideConfirmed} className="rounded-lg bg-destructive px-3 py-2 font-semibold text-destructive-foreground disabled:bg-disabled disabled:text-disabled-foreground">🎙 8 分钟录音访谈（实时转录保存）</button> : <AidtWhiteboardTimer key={threadResolutionScope} projectId={projectId} stageId={step.id} entityId={activeEntityId} sessionToken={checkpointScope.sessionToken} />)} photoSlot={canWrite ? setPhotoSlot : undefined} stage={reportMode ? 7 : step.id} />
              <WorkshopMaterialsSlot />
              {showHandoff && <details className="mx-4 my-2 max-h-[30vh] shrink-0 overflow-auto rounded-control border border-border px-3 py-2" data-testid="aidt-previous-step-handoff">
                <summary className="cursor-pointer text-13 font-medium">上一步已确认成果 · V{handoffStage.revision}</summary>
                <div className="mt-2"><WorkshopStageResult stage={handoffStage} linkToStep /></div>
              </details>}
              {showLeftTools && <div className={leftToolActive ? "flex h-full flex-col overflow-y-auto" : "shrink-0"}>
                {leftToolActive && <Link href={href("chat")} className="border-b border-border-subtle px-4 py-2 text-12">返回对话</Link>}
                {workspaceTools}
              </div>}
              <div className={leftToolActive ? "hidden" : "flex min-h-0 flex-1 flex-col"}>
              {interviewCard && activeEntityId ? canWrite ? <Chat guidedInterview threadShareTarget={threadShareTarget} guide={guide} projectId={projectId} step={step} thread={thread} entityId={activeEntityId}
                sourceEntityId={sourceProblem?.id} sourceRevision={sourceProblem?.revision} entityRevision={currentStage?.revision}
                taskHref={href("chat")} sharedContextReady={shared.read?.phase === "ready"} onResolvedThread={onResolvedThread} /> : guide
            : canWrite ? <div className="min-h-0 flex-1" data-testid="aidt-native-chat">
              <ChatHostConversationContext.Provider value={candidateKind ? {
                target: null, render: (messages, loading, running) => <AidtDefinitionCandidateChat key={threadResolutionScope + candidateKind}
                  {...definitionProps} kind={candidateKind} messages={messages} loading={loading} running={running}
                  savedDraft={shared.stages[3]?.content.draft} onCreate={async (id, change) => {
                    if (!await shared.saveDraft(change)) return false;
                    router.push(aidtHref(projectId, 3) + "&entity=" + encodeURIComponent(id));
                    return true;
                  }} />
              } : isEntityReport && activeEntityId ? {
                target: null,
                render: (messages, loading, running) => <>
                  <AidtReportConversation key={activeEntityId} messages={messages} loading={loading} running={running}
                    projectId={projectId} entityId={activeEntityId} threadId={checkpointThread} text={reportText} onChange={changeReport}
                    shared={shared.report} historyScope={reportHistoryScope} readOnly={!canWrite} />
                </>,
              } : step.id === 3 && activeEntityId ? {
                target: null,
                render: (messages, loading, running) => <>
                  <AidtDefinitionChatArtifact key={activeEntityId} {...definitionProps} entityId={activeEntityId} messages={messages} loading={loading} running={running}
                    savedDraft={shared.stages[3]?.content.draft} requestSave={requestEntitySave} />
                </>,
              } : step.id === 5 && prototypeEntityId && activeEntityId ? {
                target: null,
                render: (messages, loading, running) => <>
                  <AidtPrototypeConversation key={prototypeEntityId} projectId={projectId} designId={prototypeEntityId} ideaRevision={ideaRevision} returnContext={returnRevision && search.get("returnEntity") ? { revision: returnRevision, entityId: search.get("returnEntity")! } : undefined}
                    stageDraft={prototypeDraft} update={mutate => updateStage(5, mutate)} workflow={prototypeWorkflow}
                    messages={messages} loading={loading} running={running} readOnly={!canWrite} requestSave={requestEntitySave}
                    savePending={pendingEntitySave === entitySaveScope || shared.write.phase === "saving"} persistDraft={shared.saveDraft} />
                </>,
              } : step.id === 6 && activeEntityId ? {
                target: null,
                render: (messages, loading, running) => <>
                  {activeTest && currentStage && <AidtTestMaterialsPanel projectId={projectId} group={activeTest} savedDraft={currentStage.content.draft}
                    goal={readAidtGuideMaterials(currentStage, 6, activeTest.id).testGoal} readOnly={!canWrite} saveDraft={shared.saveDraft} />}
                  {activeTest && currentStage && <AidtTestGroupIteration projectId={projectId} entityId={activeTest.id} draft={currentStage.content.draft}
                    savedDraft={currentStage.content.draft} savedRevision={currentStage.revision} readOnly={!canWrite} saveDraft={shared.saveDraft} />}
                  <AidtTestConversation key={activeEntityId} projectId={projectId} entityId={activeEntityId} readPrototypeEntity={readAidtPrototypeEntityDraft}
                    draft={currentUi.drafts[6]!} savedDraft={shared.stages[6]?.content.draft} messages={messages}
                    loading={loading} running={running} update={mutate => updateStage(6, mutate)} readOnly={!canWrite}
                    canSave={shared.read?.phase === 'ready' && shared.write.phase !== 'saving' && !shared.needsBaseReview}
                    requestSave={requestEntitySave} />
                </>,
              } : activeBrainstorm && currentStage ? {
                target: null,
                render: (messages, loading, running) => <>
                  {staleGuidedNotice}
                  <AidtBrainstormConversation key={activeBrainstorm.id} projectId={projectId} session={activeBrainstorm} draft={currentStage.content.draft}
                    sessionToken={checkpointScope?.sessionToken}
                    messages={messages} loading={loading} running={running} readOnly={!canWrite || staleGuidedHmw} saveDraft={shared.saveDraft}
                    nextHref={staleGuidedHmw ? undefined : nextStageHref ?? undefined} />
                </>,
              } : step.id === 4 && activeEntityId ? {
                target: null,
                render: (messages, loading, running) => <>
                  {staleGuidedNotice}
                  <AidtIdeaConversation key={activeEntityId} projectId={projectId} entityId={activeEntityId}
                    draft={currentUi.drafts[4]!} savedDraft={shared.stages[4]?.content.draft} readOnly={!canWrite || staleGuidedHmw}
                    messages={messages} loading={loading} running={running} update={mutate => updateStage(4, mutate)}
                    requestSave={requestEntitySave} handoff={candidateBrainstorm ? undefined : ideaHandoff} />
                </>,
              } : problemStep && canWrite && checkpointScope ? { target: null, render: (messages, loading, running) => <AidtProblemChatReview key={threadResolutionScope} projectId={projectId} entityId={activeEntityId} stage={savedProblemStage} sessionToken={checkpointScope.sessionToken} threadId={checkpointThread} messages={messages} loading={loading} running={running} onRefresh={shared.refreshCurrentStage} /> } : syntheticInterview && activeInterview && shared.read?.phase === "ready" && !isAidtInterviewArchived(currentUi.drafts[2]!.fields, activeInterview.id) ? {
                target: null, render: (messages, loading, running) => <>
                  <AidtInterviewConversation key={activeInterview.id} interview={activeInterview} projectId={projectId} draft={currentUi.drafts[2]!} messages={messages} loading={loading} running={running} update={updateInterview} saveDraft={shared.saveDraft} onSettled={interviewReadback.onSettled} />
                  <section aria-label="合成语音测试材料" className="space-y-2">
                    <details className="rounded-lg border border-border p-3">
                      <summary className="cursor-pointer text-13 font-medium">授权和测试材料</summary>
                      <AidtInterviewWorkspace projectId={projectId} draft={currentUi.drafts[2]!} entityId={activeInterview.id}
                        readOnly={!canWrite} surface="materials" update={updateInterview} />
                    </details>
                    <details className="rounded-lg border border-border p-3">
                      <summary className="cursor-pointer text-13 font-medium">测试录音与转录</summary>
                      <AidtInterviewWorkspace projectId={projectId} draft={currentUi.drafts[2]!} entityId={activeInterview.id}
                        readOnly={!canWrite} surface="recording" update={updateInterview} />
                    </details>
                  </section>
                </>
              } : null}>
              <Chat guide={guide} problemMaterials={problemStep && savedProblemStage && activeEntityId ? { ...readAidtProblemEntityDraft(savedProblemStage.content.draft, activeEntityId).fields, ...readAidtGuideMaterials(savedProblemStage, 1, activeEntityId) } : undefined} renderProblemCandidates={problemStep && canWrite && activeEntityId && savedProblemStage && checkpointScope
                ? (messages, loading, running) => <AidtProblemCandidates key={threadResolutionScope} projectId={projectId} entityId={activeEntityId}
                  stage={savedProblemStage} sessionToken={checkpointScope.sessionToken} messages={messages} loading={loading} running={running} onRefresh={shared.refreshCurrentStage} />
                : undefined} threadShareTarget={activeEntityId ? threadShareTarget : undefined} offerInitial={showStageInput && !activeBrainstorm?.guided ? text => toChat(text, false) : undefined} key={`${uiScope}:${step.id}:${reportMode ? "report" : "stage"}:${activeEntityId ?? ""}`} entityId={activeEntityId} entityRevision={activeEntityId ? shared.stages[step.id]?.revision : undefined} sourceEntityId={sourceProblem?.id} sourceRevision={sourceProblem?.revision} projectId={projectId} step={step} thread={reportMode ? summaryThread : thread} purpose={reportMode ? "report" : undefined} returnRevision={returnRevision} returnEntity={search.get("returnEntity")} taskHref={href(reportMode ? "report" : "outcome")} onResolvedThread={onResolvedThread} savedContextRefs={activeEntityId ? [] : savedContextRefs} sharedContextRefs={sharedContextRefs} sharedContextReady={shared.read?.phase === "ready"} referencePanel={referencePanel} />
              </ChatHostConversationContext.Provider>
            </div> : guide ? <div className="min-h-0 flex-1 overflow-auto">{guide}</div> : <ProjectConversations key={uiScope} projectId={projectId} canWrite={false} />}
              </div>

            </AidtCardLayout></ChatPhotoUploadSlot.Provider>
          </AidtAssistantPanel>
        </div>
      </div>
    </div>
  </section>;
}
