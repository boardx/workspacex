"use client";

import * as React from "react";
import {
  BrainCircuit,
  ChevronLeft,
  Compass,
  FileCheck2,
  Gavel,
  Globe,
  LayoutDashboard,
  UserCheck,
} from "lucide-react";
import {
  A1_NOTE_DEFAULT_HEIGHT,
  A1_NOTE_DEFAULT_WIDTH,
  COLLABORATION_BOUNDARY_SPECS,
  resolveBilingualText,
  type AiRunScope,
  type BoardEdgeKind,
  type BoardNote,
  type BoardNoteKind,
  type BoardNoteVisibility,
  type BrainStepCode,
  type ProjectBrainEventEnvelope,
  type ProjectBrainReadModel,
} from "@repo/contracts/project-brain";
import { useI18n } from "@/lib/i18n/provider";
import {
  DEFAULT_BRAIN_ACTOR,
  completeHandoverDrill,
  createBrainArtifact,
  decideSubmission,
  executeBoardCommand,
  executeControlledRelease,
  exportBlankTemplate,
  getProjectBrainSnapshot,
  listProjectBrainEvents,
  loadOrInitializeLocalBrainEnvelope,
  publishCoCreationSynthesisToBoard,
  quoteHistoricalNoteIntoCurrent,
  recordRollbackDrillMeasurement,
  registerWorkspaceEvidenceItem,
  runConstrainedBrainAi,
  seedStressBenchmarkBoard,
  setActiveWorkshopTemplateCard,
  submitStepForReview,
  toggleEvidenceSourceRevocation,
  togglePickNoteToCoCreationDesk,
  updateBlindTakeoverDrillState,
  updateCoCreationScratchpad,
  type BrainActorContext,
  type LocalBrainAiOutput,
  type LocalBrainStoreEnvelope,
} from "@/lib/live-project-brain";
import {
  WORKSPACEX_EVIDENCE_MODULES,
  computeDeterministicHexDigest,
} from "@/lib/project-brain/industry-catalog";
import { A1CanvasStage } from "./a1-canvas-stage";
import { BrainRightSidebar, type BrainSidebarTab } from "./brain-right-sidebar";
import { BRAIN_THEME } from "./brain-theme";
import { BrainTimelineBar } from "./brain-timeline-bar";
import { BrainConsultingPathView } from "./views/consulting-path-view";
import {
  BrainDecisionsView,
  BrainDeliverablesView,
} from "./views/deliverables-and-decisions-views";
import {
  BrainMyWorkView,
  BrainPortfolioView,
} from "./views/portfolio-and-my-work-views";

export type ProjectBrainViewId =
  | "portfolio"
  | "canvas"
  | "my_work"
  | "consulting_path"
  | "deliverables"
  | "decisions";

const ACTOR_PRESETS: readonly BrainActorContext[] = [
  DEFAULT_BRAIN_ACTOR,
  {
    userId: "user-sponsor-chen",
    naturalPersonId: "np-chen-ya",
    displayName: "Chen Ya (Sponsor)",
    role: "sponsor_business_lead",
  },
  {
    userId: "user-it-zhao",
    naturalPersonId: "np-zhao-gang",
    displayName: "Zhao Gang (Client IT)",
    role: "client_it_data_owner",
  },
  {
    userId: "user-deputy-zhou",
    naturalPersonId: "np-zhou-min",
    displayName: "Zhou Min (Shift Deputy)",
    role: "frontline_backup",
  },
  {
    userId: "user-consultant-alt",
    naturalPersonId: "np-lin-zhiyuan",
    displayName: "Lin Alt Account (Same NP)",
    role: "fde",
  },
];

export interface ProjectBrainWorkspaceProps {
  readonly projectId: string;
  readonly initialView?: ProjectBrainViewId;
  readonly forceListView?: boolean;
}

export function ProjectBrainWorkspace({
  projectId,
  initialView = "canvas",
  forceListView,
}: ProjectBrainWorkspaceProps) {
  const { locale, setLocale } = useI18n();
  const isEn = locale === "en";

  const [activeView, setActiveView] = React.useState<ProjectBrainViewId>(initialView);
  const [sidebarTab, setSidebarTab] = React.useState<BrainSidebarTab>("qa");
  const [actor, setActor] = React.useState<BrainActorContext>(DEFAULT_BRAIN_ACTOR);
  const [envelope, setEnvelope] = React.useState<LocalBrainStoreEnvelope>(() =>
    loadOrInitializeLocalBrainEnvelope(projectId),
  );
  const [displayedSnapshot, setDisplayedSnapshot] = React.useState<ProjectBrainReadModel>(
    () => loadOrInitializeLocalBrainEnvelope(projectId).current,
  );
  const [events, setEvents] = React.useState<ProjectBrainEventEnvelope[]>(
    () => loadOrInitializeLocalBrainEnvelope(projectId).events,
  );
  const [asOfSeq, setAsOfSeq] = React.useState<number>(
    () => loadOrInitializeLocalBrainEnvelope(projectId).current.latestSeq,
  );
  const [stressBenchmarkMs, setStressBenchmarkMs] = React.useState<number | null>(null);
  const promptInputRef = React.useRef<HTMLTextAreaElement>(null);

  const refreshFromStore = React.useCallback(
    async (targetSeq?: number) => {
      const latestEnv = loadOrInitializeLocalBrainEnvelope(projectId);
      setEnvelope(latestEnv);
      const liveSnap = await getProjectBrainSnapshot(
        projectId,
        targetSeq !== undefined ? { asOfSeq: targetSeq } : undefined,
      );
      const evOut = await listProjectBrainEvents(projectId, { limit: 60 });
      const resolvedEnv = loadOrInitializeLocalBrainEnvelope(projectId);
      setEnvelope(resolvedEnv);
      setEvents(evOut.items);
      setDisplayedSnapshot(liveSnap);
      setAsOfSeq(targetSeq ?? liveSnap.latestSeq);
    },
    [projectId],
  );

  React.useEffect(() => {
    void refreshFromStore();
  }, [refreshFromStore]);

  async function handleScrubSeq(nextSeq: number) {
    setAsOfSeq(nextSeq);
    const snap = await getProjectBrainSnapshot(projectId, { asOfSeq: nextSeq });
    setDisplayedSnapshot(snap);
  }

  function handleFocusBrainQa() {
    setActiveView("canvas");
    setSidebarTab("qa");
    setTimeout(() => promptInputRef.current?.focus(), 0);
  }

  async function handleCreateNote(input: {
    kind: BoardNoteKind;
    visibility: BoardNoteVisibility;
    title: string;
    body: string;
    x: number;
    y: number;
  }) {
    const noteId = `note-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    await executeBoardCommand(
      projectId,
      displayedSnapshot.boardId,
      {
        op: "create_note",
        noteId,
        kind: input.kind,
        title: input.title,
        preview: input.body.slice(0, 140),
        body: input.body,
        x: input.x,
        y: input.y,
        width: A1_NOTE_DEFAULT_WIDTH,
        height: A1_NOTE_DEFAULT_HEIGHT,
        rotationDeg: 0,
        sheetIndex: 0,
        visibility: input.visibility,
        evidenceRefs: [],
        sourceRevLinks: [],
      },
      actor,
    );
    await refreshFromStore();
  }

  async function handleUpdateNoteText(noteId: string, expectedRev: number, title: string, body: string) {
    await executeBoardCommand(
      projectId,
      displayedSnapshot.boardId,
      {
        op: "update_note",
        noteId,
        expectedRev,
        title,
        preview: body.slice(0, 140),
        body,
      },
      actor,
    );
    await refreshFromStore();
  }

  async function handleMoveNote(noteId: string, expectedRev: number, x: number, y: number) {
    await executeBoardCommand(
      projectId,
      displayedSnapshot.boardId,
      {
        op: "move_note",
        noteId,
        expectedRev,
        x,
        y,
      },
      actor,
    );
    await refreshFromStore();
  }

  async function handleVoteToggle(noteId: string) {
    await executeBoardCommand(
      projectId,
      displayedSnapshot.boardId,
      {
        op: "record_vote",
        noteId,
      },
      actor,
    );
    await refreshFromStore();
  }

  function handlePickToggle(note: BoardNote) {
    const updated = togglePickNoteToCoCreationDesk(projectId, note);
    setEnvelope(updated);
  }

  async function handleCreateEdge(kind: BoardEdgeKind, fromNoteId: string, toNoteId: string) {
    const fromNote = displayedSnapshot.notes.find((n) => n.id === fromNoteId);
    await executeBoardCommand(
      projectId,
      displayedSnapshot.boardId,
      {
        op: "create_edge",
        edgeId: `edge-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        kind,
        fromNoteId,
        toNoteId,
        sourceRev: kind === "reference" ? (fromNote?.rev ?? 1) : null,
        label: kind === "reference" ? `rev#${fromNote?.rev ?? 1}` : null,
      },
      actor,
    );
    await refreshFromStore();
  }

  async function handleRaiseObjection(note: BoardNote, reason: string) {
    await executeBoardCommand(
      projectId,
      displayedSnapshot.boardId,
      {
        op: "raise_blocking_objection",
        objectionId: `obj-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        targetKind: "note",
        targetId: note.id,
        ownerUserId: note.authorId,
        backupApproverUserId: "user-deputy-zhou",
        reason,
      },
      actor,
    );
    await refreshFromStore();
  }

  async function handleRespondObjection(objectionId: string, ownerResponse: string) {
    await executeBoardCommand(
      projectId,
      displayedSnapshot.boardId,
      {
        op: "respond_blocking_objection",
        objectionId,
        ownerResponse,
      },
      actor,
    );
    await refreshFromStore();
  }

  async function handleResolveObjection(objectionId: string, resolutionSummary: string) {
    await executeBoardCommand(
      projectId,
      displayedSnapshot.boardId,
      {
        op: "resolve_blocking_objection",
        objectionId,
        resolutionSummary,
      },
      actor,
    );
    await refreshFromStore();
  }

  async function handleQuoteHistoricalNote(note: BoardNote) {
    await quoteHistoricalNoteIntoCurrent(projectId, note, asOfSeq, actor);
    await refreshFromStore();
  }

  async function handleRunAiQa(input: {
    brainStepCode: BrainStepCode;
    scope: AiRunScope;
    instruction: string;
  }) {
    await runConstrainedBrainAi(
      projectId,
      {
        idempotencyKey: `ai-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        brainStepCode: input.brainStepCode,
        boardId: displayedSnapshot.boardId,
        mode: "project_qa",
        scope: input.scope,
        pickedNoteIds: envelope.pickedNotes.map((p) => p.noteId),
        pickedEvidenceRefs: envelope.evidenceRegistry
          .filter((ev) => ev.ref.revokedAt === null)
          .slice(0, 3)
          .map((ev) => ev.ref),
        instruction: input.instruction,
        boundary: displayedSnapshot.activeBoundary,
      },
      actor,
    );
    await refreshFromStore();
  }

  async function handleConvertAiOutputToNote(out: LocalBrainAiOutput) {
    const body = isEn ? out.answerEn : out.answerZh;
    await handleCreateNote({
      kind: "idea",
      visibility: "private_draft",
      title: isEn
        ? `[AI Draft · ${out.brainStepCode}] ${out.instruction.slice(0, 36)}`
        : `【AI 草稿 · ${out.brainStepCode}】${out.instruction.slice(0, 28)}`,
      body,
      x: 540,
      y: 660,
    });
  }

  async function handlePublishSynthesis(title: string, body: string) {
    await publishCoCreationSynthesisToBoard(projectId, { title, body }, actor);
    await refreshFromStore();
  }

  function handleRunStressBenchmark() {
    const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
    const updated = seedStressBenchmarkBoard(projectId, 500, 800);
    setEnvelope(updated);
    setDisplayedSnapshot(updated.current);
    setEvents(updated.events);
    setAsOfSeq(updated.current.latestSeq);
    const elapsed = Math.round((typeof performance !== "undefined" ? performance.now() : Date.now()) - t0);
    setStressBenchmarkMs(elapsed);
  }

  const views: ReadonlyArray<{
    id: ProjectBrainViewId;
    zh: string;
    en: string;
    icon: React.ReactNode;
  }> = [
    { id: "portfolio", zh: "组合总览", en: "Portfolio", icon: <LayoutDashboard aria-hidden className="h-3.5 w-3.5" /> },
    { id: "canvas", zh: "项目大脑 (A1)", en: "Project Brain", icon: <BrainCircuit aria-hidden className="h-3.5 w-3.5" /> },
    { id: "my_work", zh: "我的工作", en: "My Work", icon: <UserCheck aria-hidden className="h-3.5 w-3.5" /> },
    { id: "consulting_path", zh: "咨询路径", en: "Consulting Path", icon: <Compass aria-hidden className="h-3.5 w-3.5" /> },
    { id: "deliverables", zh: "成果与证据", en: "Deliverables", icon: <FileCheck2 aria-hidden className="h-3.5 w-3.5" /> },
    { id: "decisions", zh: "决策与交接", en: "Decisions", icon: <Gavel aria-hidden className="h-3.5 w-3.5" /> },
  ];

  const latestSeq = envelope.current.latestSeq;
  const readOnly = asOfSeq < latestSeq;

  return (
    <div
      className="flex h-full min-h-dvh w-full flex-col overflow-x-hidden bg-background text-card-foreground"
      data-testid="project-brain-workspace"
    >
      {/* Top Workspace Header */}
      <header
        style={{ backgroundColor: BRAIN_THEME.toolbarNavy, color: BRAIN_THEME.textPrimary, borderColor: "rgba(120,241,220,0.2)" }}
        className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5"
      >
        <div className="flex flex-wrap items-center gap-2.5">
          <a
            href={`/projects/${encodeURIComponent(projectId)}`}
            data-testid="project-brain-back-link"
            style={{ backgroundColor: BRAIN_THEME.sidebarNavy, color: BRAIN_THEME.textSecondary }}
            className="inline-flex items-center gap-1 rounded-control px-2.5 py-1 text-11 font-medium transition-colors"
          >
            <ChevronLeft aria-hidden className="h-3.5 w-3.5" />
            <span>{isEn ? "Project Hub" : "返回项目工作台"}</span>
          </a>

          <h1 className="text-14 font-bold tracking-tight" data-testid="project-brain-header-title">
            {resolveBilingualText(displayedSnapshot.title, isEn ? "en" : "zh-CN")}
          </h1>

          <span
            style={{ backgroundColor: "rgba(120,241,220,0.16)", color: BRAIN_THEME.cyan }}
            className="rounded-sm px-2 py-0.5 font-mono text-10 font-semibold"
          >
            {displayedSnapshot.industryPackCode}
          </span>

          <span
            style={{ backgroundColor: "rgba(196,180,255,0.16)", color: BRAIN_THEME.purple }}
            className="rounded-sm px-2 py-0.5 text-10 font-medium"
          >
            {resolveBilingualText(
              COLLABORATION_BOUNDARY_SPECS[displayedSnapshot.activeBoundary].label,
              isEn ? "en" : "zh-CN",
            )}
          </span>
        </div>

        {/* 6-View Switcher */}
        <nav
          role="tablist"
          aria-label={isEn ? "Project Brain Views" : "项目大脑六视图切换"}
          data-testid="project-brain-view-switcher"
          className="flex flex-wrap items-center gap-1"
        >
          {views.map((v) => {
            const selected = activeView === v.id;
            const slug = v.id.replace(/_/g, "-");
            return (
              <button
                key={v.id}
                type="button"
                role="tab"
                aria-selected={selected}
                data-testid={`project-brain-view-tab-${slug}`}
                onClick={() => setActiveView(v.id)}
                style={{
                  backgroundColor: selected ? BRAIN_THEME.cyan : BRAIN_THEME.sidebarNavy,
                  color: selected ? BRAIN_THEME.canvasNavy : BRAIN_THEME.textSecondary,
                }}
                className="inline-flex items-center gap-1 rounded-control px-2.5 py-1 text-11 font-semibold transition-colors"
              >
                {v.icon}
                <span>{isEn ? v.en : v.zh}</span>
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-2">
          <select
            aria-label={isEn ? "Active natural-person role" : "切换自然人角色视角"}
            data-testid="project-brain-actor-select"
            value={actor.userId}
            onChange={(e) => {
              const found = ACTOR_PRESETS.find((a) => a.userId === e.target.value);
              if (found) setActor(found);
            }}
            style={{ backgroundColor: BRAIN_THEME.sidebarNavy, color: BRAIN_THEME.textSecondary, borderColor: "rgba(148,163,184,0.28)" }}
            className="h-7 rounded-control border px-2 text-11"
          >
            {ACTOR_PRESETS.map((a) => (
              <option key={a.userId} value={a.userId}>
                {a.displayName} ({a.naturalPersonId})
              </option>
            ))}
          </select>

          <button
            type="button"
            data-testid="project-brain-lang-toggle"
            onClick={() => setLocale(isEn ? "zh-CN" : "en")}
            style={{ backgroundColor: BRAIN_THEME.sidebarNavy, color: BRAIN_THEME.cyan, borderColor: "rgba(120,241,220,0.35)" }}
            className="inline-flex h-7 items-center gap-1 rounded-control border px-2.5 text-11 font-semibold transition-colors"
          >
            <Globe aria-hidden className="h-3.5 w-3.5" />
            <span>{isEn ? "中文" : "EN"}</span>
          </button>
        </div>
      </header>

      {/* Active Workspace View */}
      {activeView === "canvas" ? (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
            <A1CanvasStage
              snapshot={displayedSnapshot}
              asOfSeq={asOfSeq}
              isEn={isEn}
              actor={actor}
              pickedNotes={envelope.pickedNotes}
              workshopCardId={envelope.activeWorkshopCardId}
              forceListView={forceListView}
              onWorkshopCardChange={(next) => {
                const updated = setActiveWorkshopTemplateCard(projectId, next);
                setEnvelope(updated);
              }}
              onFocusBrainQa={handleFocusBrainQa}
              onCreateNote={(inp) => void handleCreateNote(inp)}
              onUpdateNoteText={(id, rev, t, b) => void handleUpdateNoteText(id, rev, t, b)}
              onMoveNote={(id, rev, x, y) => void handleMoveNote(id, rev, x, y)}
              onVoteToggle={(id) => void handleVoteToggle(id)}
              onPickToggle={handlePickToggle}
              onCreateEdge={(k, from, to) => void handleCreateEdge(k, from, to)}
              onRaiseObjection={(n, r) => void handleRaiseObjection(n, r)}
              onRespondObjection={(id, r) => void handleRespondObjection(id, r)}
              onResolveObjection={(id, s) => void handleResolveObjection(id, s)}
              onQuoteHistoricalNote={(n) => void handleQuoteHistoricalNote(n)}
            />

            <BrainRightSidebar
              snapshot={displayedSnapshot}
              isEn={isEn}
              readOnly={readOnly}
              activeTab={sidebarTab}
              pickedNotes={envelope.pickedNotes}
              scratchpadDraft={envelope.scratchpadDraft}
              aiOutputs={envelope.aiOutputs}
              artifacts={envelope.artifacts}
              promptInputRef={promptInputRef}
              onTabChange={setSidebarTab}
              onRunAiQa={handleRunAiQa}
              onConvertAiOutputToNote={(out) => void handleConvertAiOutputToNote(out)}
              onUnpickNote={handlePickToggle}
              onScratchpadChange={(draft) => {
                const updated = updateCoCreationScratchpad(projectId, draft);
                setEnvelope(updated);
              }}
              onPublishSynthesis={handlePublishSynthesis}
              onJumpToView={(target) => setActiveView(target)}
            />
          </div>

          <BrainTimelineBar
            snapshot={displayedSnapshot}
            latestSeq={latestSeq}
            asOfSeq={asOfSeq}
            events={events}
            isEn={isEn}
            onChangeAsOfSeq={(seq) => void handleScrubSeq(seq)}
            onQuoteNoteToCurrent={(note) => void handleQuoteHistoricalNote(note)}
          />
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto bg-background">
          {activeView === "portfolio" && (
            <BrainPortfolioView
              snapshot={displayedSnapshot}
              artifacts={envelope.artifacts}
              valueLedger={envelope.valueLedger}
              isEn={isEn}
              stressBenchmarkMs={stressBenchmarkMs}
              onRunStressBenchmark={handleRunStressBenchmark}
              onOpenCanvas={() => setActiveView("canvas")}
            />
          )}

          {activeView === "my_work" && (
            <BrainMyWorkView
              snapshot={displayedSnapshot}
              actor={actor}
              submissions={envelope.submissions}
              pickedNotes={envelope.pickedNotes}
              isEn={isEn}
              onJumpToDeliverables={() => setActiveView("deliverables")}
              onJumpToCanvasCoCreation={() => {
                setActiveView("canvas");
                setSidebarTab("cocreation");
              }}
            />
          )}

          {activeView === "consulting_path" && (
            <BrainConsultingPathView snapshot={displayedSnapshot} isEn={isEn} />
          )}

          {activeView === "deliverables" && (
            <BrainDeliverablesView
              snapshot={displayedSnapshot}
              actor={actor}
              isEn={isEn}
              evidenceRegistry={envelope.evidenceRegistry}
              artifacts={envelope.artifacts}
              submissions={envelope.submissions}
              onPickWorkspaceModuleEvidence={(moduleKey, stepCode) => {
                const mod = WORKSPACEX_EVIDENCE_MODULES.find((m) => m.key === moduleKey);
                if (!mod) return;
                const updated = registerWorkspaceEvidenceItem(projectId, {
                  moduleKey: mod.key,
                  sourceKind: mod.sourceKind,
                  title: mod.sampleTitle,
                  excerpt: isEn ? mod.sampleExcerpt.en : mod.sampleExcerpt.zh,
                  linkedStepCodes: [stepCode],
                });
                setEnvelope(updated);
                setDisplayedSnapshot(updated.current);
              }}
              onToggleSourceRevocation={(assetId, revoked) => {
                const updated = toggleEvidenceSourceRevocation(projectId, assetId, revoked, actor);
                setEnvelope(updated);
                setDisplayedSnapshot(updated.current);
                setEvents(updated.events);
                setAsOfSeq(updated.current.latestSeq);
              }}
              onCreateAndSubmitStep={async (brainStepCode, markdown) => {
                const validRefs = envelope.evidenceRegistry
                  .filter((ev) => ev.ref.revokedAt === null)
                  .slice(0, 2)
                  .map((ev) => ev.ref);
                const digest = computeDeterministicHexDigest(`${brainStepCode}:${markdown}`);
                const artOut = await createBrainArtifact(
                  projectId,
                  {
                    idempotencyKey: `art-${Date.now()}`,
                    brainStepCode,
                    title: {
                      zh: `步骤 ${brainStepCode} 交付包`,
                      en: `Step ${brainStepCode} Deliverable Packet`,
                    },
                    format: "markdown",
                    contentMarkdown: markdown,
                    contentDigest: digest,
                    evidenceRefs: validRefs,
                    sourceNoteIds: displayedSnapshot.notes.slice(0, 2).map((n) => n.id),
                    visibility: displayedSnapshot.activeBoundary,
                  },
                  actor,
                );
                await submitStepForReview(
                  projectId,
                  brainStepCode,
                  {
                    idempotencyKey: `sub-${Date.now()}`,
                    expectedAttempt: 0,
                    deliverableArtifactId: artOut.artifactId,
                    deliverableArtifactRev: artOut.artifactRev,
                    deliverableDigest: digest,
                    evidenceRefs: validRefs,
                    submissionNote: markdown.slice(0, 160),
                  },
                  actor,
                );
                await refreshFromStore();
              }}
              onDecideSubmission={async (submissionId, decision, deliverableDigest) => {
                await decideSubmission(
                  projectId,
                  submissionId,
                  {
                    idempotencyKey: `dec-${Date.now()}`,
                    decision,
                    deliverableDigest,
                    rationale:
                      decision === "accept"
                        ? "Verified by independent natural-person reviewer."
                        : "Returned for dual-citation revision.",
                  },
                  actor,
                );
                await refreshFromStore();
              }}
              onExportBlankTemplate={() => exportBlankTemplate(projectId)}
            />
          )}

          {activeView === "decisions" && (
            <BrainDecisionsView
              snapshot={displayedSnapshot}
              actor={actor}
              isEn={isEn}
              releaseState={envelope.releaseState}
              handoverState={envelope.handoverState}
              valueLedger={envelope.valueLedger}
              onRespondObjection={(id, r) => void handleRespondObjection(id, r)}
              onResolveObjection={(id, s) => void handleResolveObjection(id, s)}
              onExecuteRelease={async (bizSigner, itSigner) => {
                await executeControlledRelease(
                  projectId,
                  envelope.releaseState.releaseId,
                  {
                    idempotencyKey: `rel-${Date.now()}`,
                    packetDigest: envelope.releaseState.packetDigest,
                    businessSignoffUserId: bizSigner,
                    itSignoffUserId: itSigner,
                    rollbackPlanRef: envelope.releaseState.rollbackPlanRef,
                    firstWaveSampleLimit: envelope.releaseState.firstWaveSampleLimit,
                  },
                  actor,
                );
                await refreshFromStore();
              }}
              onRecordRollbackDrill={(sec) => {
                const updated = recordRollbackDrillMeasurement(projectId, sec);
                setEnvelope(updated);
              }}
              onUpdateBlindTakeover={(patch) => {
                const updated = updateBlindTakeoverDrillState(projectId, patch);
                setEnvelope(updated);
              }}
              onCompleteHandover={async (bizSigner, itSigner) => {
                await completeHandoverDrill(
                  projectId,
                  envelope.handoverState.handoverId,
                  {
                    idempotencyKey: `ho-${Date.now()}`,
                    handoverDigest: envelope.handoverState.handoverDigest,
                    blindDrillArtifactId: envelope.handoverState.blindDrillArtifactId,
                    blindDrillDigest: envelope.handoverState.blindDrillDigest,
                    clientBusinessSignerUserId: bizSigner,
                    clientItSignerUserId: itSigner,
                    revokeConsultantPrivileges: true,
                  },
                  actor,
                );
                await refreshFromStore();
              }}
            />
          )}
        </div>
      )}
    </div>
  );
}
