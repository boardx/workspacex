import * as projectBrain from "@repo/contracts/project-brain";
import type { z } from "zod";
import { ApiError } from "../api-client";
import { computeDeterministicHexDigest } from "./industry-catalog";
import { buildSeedEvidenceRegistry, buildSeedNotes } from "./local-brain-seed";

type ProjectBrainReadModel = z.infer<typeof projectBrain.ProjectBrainReadModel>;
type ProjectBrainEventEnvelope = z.infer<typeof projectBrain.ProjectBrainEventEnvelope>;
type BoardNote = z.infer<typeof projectBrain.BoardNote>;
type BoardEdge = z.infer<typeof projectBrain.BoardEdge>;
type BoardCommand = z.infer<typeof projectBrain.BoardCommand>;
type BrainStepCode = z.infer<typeof projectBrain.BrainStepCode>;
type BrainStepRun = z.infer<typeof projectBrain.BrainStepRun>;
type StepRoleAssignment = z.infer<typeof projectBrain.StepRoleAssignment>;
type EvidenceRef = z.infer<typeof projectBrain.EvidenceRef>;
type MethodPlanPresetKey = z.infer<typeof projectBrain.MethodPlanPresetKey>;
type CollaborationBoundary = z.infer<typeof projectBrain.CollaborationBoundary>;
type ProjectBrainRole = z.infer<typeof projectBrain.ProjectBrainRole>;

export interface BrainActorContext {
  readonly userId: string;
  readonly naturalPersonId: string;
  readonly displayName: string;
  readonly role: ProjectBrainRole;
}

export const DEFAULT_BRAIN_ACTOR: BrainActorContext = {
  userId: "user-consultant-lin",
  naturalPersonId: "np-lin-zhiyuan",
  displayName: "Lin Zhiyuan",
  role: "partner_consultant",
};

export interface PickedCoCreationNote {
  readonly noteId: string;
  readonly frozenRev: number;
  readonly frozenTitle: string;
  readonly frozenBody: string;
  readonly kind: z.infer<typeof projectBrain.BoardNoteKind>;
  readonly pickedAt: string;
}

export interface LocalBrainArtifactRecord {
  readonly artifactId: string;
  readonly artifactRev: number;
  readonly brainStepCode: BrainStepCode;
  readonly title: z.infer<typeof projectBrain.BilingualText>;
  readonly format: "markdown" | "canvas_snapshot" | "structured_sheet" | "packet";
  readonly contentMarkdown: string;
  readonly contentDigest: string;
  readonly evidenceRefs: EvidenceRef[];
  readonly sourceNoteIds: string[];
  readonly visibility: CollaborationBoundary;
  readonly needsReview: boolean;
  readonly createdAt: string;
}

export interface LocalBrainSubmissionRecord {
  readonly submissionId: string;
  readonly brainStepCode: BrainStepCode;
  readonly attempt: number;
  readonly submitterUserId: string;
  readonly submitterNaturalPersonId: string;
  readonly deliverableArtifactId: string;
  readonly deliverableArtifactRev: number;
  readonly deliverableDigest: string;
  readonly submissionNote: string;
  readonly status: "submitted" | "accepted" | "returned";
  readonly submittedAt: string;
  readonly reviewerNaturalPersonId: string | null;
  readonly rationale: string | null;
  readonly decidedAt: string | null;
}

export interface LocalBrainAiOutput {
  readonly aiRunId: string;
  readonly brainStepCode: BrainStepCode;
  readonly mode: z.infer<typeof projectBrain.AiRunMode>;
  readonly scope: z.infer<typeof projectBrain.AiRunScope>;
  readonly instruction: string;
  readonly answerZh: string;
  readonly answerEn: string;
  readonly citedNoteIds: string[];
  readonly citedEvidenceIds: string[];
  readonly createdAt: string;
}

export interface LocalRegisteredEvidence {
  readonly id: string;
  readonly moduleKey: string;
  readonly title: z.infer<typeof projectBrain.BilingualText>;
  readonly linkedStepCodes: BrainStepCode[];
  readonly ref: EvidenceRef;
}

export interface LocalControlledReleaseState {
  readonly releaseId: string;
  readonly packetDigest: string;
  readonly businessSignoffUserId: string | null;
  readonly businessSignerNaturalPersonId: string | null;
  readonly itSignoffUserId: string | null;
  readonly itSignerNaturalPersonId: string | null;
  readonly rollbackPlanRef: string;
  readonly firstWaveSampleLimit: number;
  readonly rollbackElapsedSeconds: number | null;
  readonly rollbackPassedWithinSla: boolean;
  readonly executedAt: string | null;
}

export interface LocalBlindTakeoverState {
  readonly handoverId: string;
  readonly handoverDigest: string;
  readonly blindDrillArtifactId: string;
  readonly blindDrillDigest: string;
  readonly hintsProvided: number;
  readonly routinePassedCount: number;
  readonly exceptionPassedCount: number;
  readonly clientBusinessSignerUserId: string;
  readonly clientItSignerUserId: string;
  readonly completedAt: string | null;
}

export interface LocalValueLedgerState {
  readonly denominatorFormula: string;
  readonly checkpoints: readonly {
    readonly horizon: "D+7" | "D+30" | "D+90";
    readonly adoptedCount: number;
    readonly totalCount: number;
  }[];
  readonly grossSavedHours: number;
  readonly reviewDeductionHours: number;
  readonly exceptionDeductionHours: number;
  readonly maintenanceDeductionHours: number;
  readonly cashBooked: boolean;
  readonly consultantHoursSpent: number;
  readonly modelTokensUsed: number;
  readonly modelCostUsd: number;
}

export interface LocalEngagementMeta {
  readonly targetMetric: string;
  readonly baselineValue: string;
  readonly denominatorFormula: string;
  readonly safetyGuardrails: string;
  readonly stopAuthorityRole: ProjectBrainRole;
  readonly ownerUserId: string;
  readonly ownerNaturalPersonId: string;
  readonly reviewerUserId: string;
  readonly reviewerNaturalPersonId: string;
  readonly backupReviewerUserId: string;
  readonly clientLeadUserId: string;
}

export interface LocalBrainStoreEnvelope {
  readonly version: 1;
  readonly current: ProjectBrainReadModel;
  readonly historyBySeq: Record<string, ProjectBrainReadModel>;
  readonly events: ProjectBrainEventEnvelope[];
  readonly pickedNotes: PickedCoCreationNote[];
  readonly scratchpadDraft: string;
  readonly artifacts: LocalBrainArtifactRecord[];
  readonly submissions: LocalBrainSubmissionRecord[];
  readonly aiOutputs: LocalBrainAiOutput[];
  readonly evidenceRegistry: LocalRegisteredEvidence[];
  readonly releaseState: LocalControlledReleaseState;
  readonly handoverState: LocalBlindTakeoverState;
  readonly valueLedger: LocalValueLedgerState;
  readonly activeWorkshopCardId: "NONE" | "A" | "B" | "C" | "D" | "E" | "F" | "G";
  readonly engagementMeta: LocalEngagementMeta;
}

const memoryFallback = new Map<string, string>();

export function localBrainStorageKey(projectId: string): string {
  return `wsx.projectBrain.v1.${projectId}`;
}

function readRawStorage(key: string): string | null {
  if (typeof window !== "undefined" && window.localStorage) {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return memoryFallback.get(key) ?? null;
    }
  }
  return memoryFallback.get(key) ?? null;
}

function writeRawStorage(key: string, value: string): void {
  memoryFallback.set(key, value);
  if (typeof window !== "undefined" && window.localStorage) {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // Keep memory fallback synchronized when storage quota is exceeded.
    }
  }
}

export function clearLocalBrainStore(projectId: string): void {
  const key = localBrainStorageKey(projectId);
  memoryFallback.delete(key);
  if (typeof window !== "undefined" && window.localStorage) {
    try {
      window.localStorage.removeItem(key);
    } catch {
      // Ignore storage access failures in restricted environments.
    }
  }
}

function throwBrainApiError(
  status: number,
  errorCode: z.infer<typeof projectBrain.ProjectBrainErrorCode>,
): never {
  const message = projectBrain.PROJECT_BRAIN_ERROR_MESSAGES[errorCode];
  throw new ApiError(status, errorCode, { errorCode, reasonCode: errorCode, message });
}

export function buildDefaultAssignments(
  selectedStepCodes: readonly BrainStepCode[],
  meta?: Partial<LocalEngagementMeta>,
): StepRoleAssignment[] {
  const ownerUserId = meta?.ownerUserId ?? "user-consultant-lin";
  const ownerNaturalPersonId = meta?.ownerNaturalPersonId ?? "np-lin-zhiyuan";
  const reviewerUserId = meta?.reviewerUserId ?? "user-sponsor-chen";
  const reviewerNaturalPersonId = meta?.reviewerNaturalPersonId ?? "np-chen-ya";
  const backupUserId = meta?.backupReviewerUserId ?? "user-deputy-zhou";

  return selectedStepCodes.map((brainStepCode) => ({
    brainStepCode,
    ownerUserId,
    ownerNaturalPersonId,
    ownerRole: "partner_consultant",
    reviewerUserId,
    reviewerNaturalPersonId,
    reviewerRole: "sponsor_business_lead",
    backupOwnerUserId: backupUserId,
    backupRole: "frontline_backup",
  }));
}

function buildInitialStepRuns(
  selectedStepCodes: readonly BrainStepCode[],
  assignments: readonly StepRoleAssignment[],
  nowIso: string,
): BrainStepRun[] {
  const assignmentByCode = new Map(assignments.map((a) => [a.brainStepCode, a]));
  return selectedStepCodes.map((brainStepCode) => {
    const assigned = assignmentByCode.get(brainStepCode) ?? {
      brainStepCode,
      ownerUserId: "user-consultant-lin",
      ownerNaturalPersonId: "np-lin-zhiyuan",
      ownerRole: "partner_consultant" as const,
      reviewerUserId: "user-sponsor-chen",
      reviewerNaturalPersonId: "np-chen-ya",
      reviewerRole: "sponsor_business_lead" as const,
      backupOwnerUserId: "user-deputy-zhou",
    };
    const directUpstream = projectBrain.getDirectUpstreamStepCodes(brainStepCode);
    return {
      brainStepCode,
      state: directUpstream.length === 0 ? "ready" : "blocked",
      attempt: 0,
      ownerUserId: assigned.ownerUserId,
      ownerNaturalPersonId: assigned.ownerNaturalPersonId,
      ownerRole: assigned.ownerRole,
      reviewerUserId: assigned.reviewerUserId,
      reviewerNaturalPersonId: assigned.reviewerNaturalPersonId,
      reviewerRole: assigned.reviewerRole,
      backupOwnerUserId: assigned.backupOwnerUserId,
      submitterNaturalPersonId: null,
      acceptedByNaturalPersonId: null,
      latestSubmissionId: null,
      deliverableArtifactId: null,
      deliverableArtifactRev: null,
      openBlockingObjectionCount: 0,
      evidenceRefs: [],
      updatedAt: nowIso,
    };
  });
}

function recomputeReadModelProjections(model: ProjectBrainReadModel): ProjectBrainReadModel {
  const workingActions = projectBrain.deriveEightWorkingActions(model.stepRuns, {
    selectedStepCodes: model.selectedStepCodes,
  });
  const clientSummaryRecords = projectBrain.deriveSixClientSummaryRecords(model.stepRuns, {
    selectedStepCodes: model.selectedStepCodes,
  });
  return {
    ...model,
    workingActions,
    clientSummaryRecords,
  };
}

export function createInitialLocalBrainEnvelope(
  projectId: string,
  options?: {
    industryPackCode?: string;
    presetKey?: MethodPlanPresetKey;
    title?: z.infer<typeof projectBrain.BilingualText>;
    defaultBoundary?: CollaborationBoundary;
    initialAssignments?: readonly StepRoleAssignment[];
    seedStarterNotes?: boolean;
    engagementMeta?: Partial<LocalEngagementMeta>;
  },
): LocalBrainStoreEnvelope {
  const nowIso = new Date().toISOString();
  const presetKey = options?.presetKey ?? "full_transformation";
  const industryPackCode = options?.industryPackCode ?? "S01";
  const selectedStepCodes = [...projectBrain.METHOD_PLAN_PRESETS[presetKey].brainStepCodes];
  const assignments =
    options?.initialAssignments && options.initialAssignments.length > 0
      ? [...options.initialAssignments]
      : buildDefaultAssignments(selectedStepCodes, options?.engagementMeta);

  const dagCheck = projectBrain.validateMethodPlanDag(selectedStepCodes, assignments);
  if (!dagCheck.valid && dagCheck.primaryErrorCode) {
    throwBrainApiError(dagCheck.primaryErrorCode === "SELF_REVIEW" ? 403 : 400, dagCheck.primaryErrorCode);
  }

  const boardId = `board-${projectId}`;
  const evidenceRegistry = buildSeedEvidenceRegistry();
  const seeded = options?.seedStarterNotes === false
    ? { notes: [] as BoardNote[], edges: [] as BoardEdge[] }
    : buildSeedNotes(projectId, boardId, evidenceRegistry, nowIso);
  const stepRuns = buildInitialStepRuns(selectedStepCodes, assignments, nowIso);
  const title = options?.title ?? {
    zh: "云屿旅宿 · 湖滨店 H17 项目大脑",
    en: "Yunyu Lakeside H17 Project Brain",
  };
  const activeBoundary = options?.defaultBoundary ?? "joint_project_room";

  const baseModel = recomputeReadModelProjections({
    projectId,
    boardId,
    industryPackCode,
    presetKey,
    planRev: 1,
    latestSeq: 1,
    title,
    activeBoundary,
    selectedStepCodes,
    assignments,
    stepRuns,
    workingActions: [],
    clientSummaryRecords: [],
    notes: seeded.notes,
    edges: seeded.edges,
    comments: [],
    votes: [],
    blockingObjections: [],
    nextCursor: null,
  });

  const bootEvent: ProjectBrainEventEnvelope = {
    id: `evt-${projectId}-1`,
    projectId,
    boardId,
    seq: 1,
    kind: "engagement.bootstrapped",
    actorId: assignments[0]?.ownerUserId ?? DEFAULT_BRAIN_ACTOR.userId,
    at: nowIso,
    entityId: projectId,
    rev: 1,
    payload: { presetKey, industryPackCode, stepCount: selectedStepCodes.length },
    causationId: null,
    visibility: "joint_project_room",
    requiredGrantPurpose: "joint_delivery",
  };

  const packetDigest = computeDeterministicHexDigest(`release:${projectId}:REL-r3`);
  const handoverDigest = computeDeterministicHexDigest(`handover:${projectId}:09.3`);
  const blindDrillDigest = computeDeterministicHexDigest(`blind-drill:${projectId}:09.2`);

  return {
    version: 1,
    current: baseModel,
    historyBySeq: { "1": baseModel },
    events: [bootEvent],
    pickedNotes: [],
    scratchpadDraft: "",
    artifacts: [],
    submissions: [],
    aiOutputs: [],
    evidenceRegistry,
    releaseState: {
      releaseId: "rel-r3",
      packetDigest,
      businessSignoffUserId: null,
      businessSignerNaturalPersonId: null,
      itSignoffUserId: null,
      itSignerNaturalPersonId: null,
      rollbackPlanRef: "rb-plan-h17-5min",
      firstWaveSampleLimit: 20,
      rollbackElapsedSeconds: null,
      rollbackPassedWithinSla: false,
      executedAt: null,
    },
    handoverState: {
      handoverId: "ho-h17-01",
      handoverDigest,
      blindDrillArtifactId: "art-blind-drill-09-2",
      blindDrillDigest,
      hintsProvided: 0,
      routinePassedCount: 0,
      exceptionPassedCount: 0,
      clientBusinessSignerUserId: "user-sponsor-chen",
      clientItSignerUserId: "user-it-zhao",
      completedAt: null,
    },
    valueLedger: {
      denominatorFormula:
        options?.engagementMeta?.denominatorFormula ??
        "10:00-12:00 valid Gold late-checkout inquiries (routine N=60, conflict N=20); net = gross - review - exception - maintenance",
      checkpoints: [
        { horizon: "D+7", adoptedCount: 14, totalCount: 20 },
        { horizon: "D+30", adoptedCount: 52, totalCount: 80 },
        { horizon: "D+90", adoptedCount: 49, totalCount: 80 },
      ],
      grossSavedHours: 12,
      reviewDeductionHours: 4,
      exceptionDeductionHours: 3,
      maintenanceDeductionHours: 1,
      cashBooked: false,
      consultantHoursSpent: 46,
      modelTokensUsed: 184200,
      modelCostUsd: 3.68,
    },
    activeWorkshopCardId: "A",
    engagementMeta: {
      targetMetric: options?.engagementMeta?.targetMetric ?? "Median wait <= 10m, P7xR3 false promises 0/20",
      baselineValue: options?.engagementMeta?.baselineValue ?? "18m median wait (40m/5m=8 slots vs 10 peak inquiries)",
      denominatorFormula:
        options?.engagementMeta?.denominatorFormula ??
        "All valid Gold late-checkout inquiries in 10:00-12:00 window (routine N=60, conflict N=20)",
      safetyGuardrails:
        options?.engagementMeta?.safetyGuardrails ??
        "Zero direct guest promises, zero PMS write access, zero auto-outbound messages, rollback <= 5m",
      stopAuthorityRole: options?.engagementMeta?.stopAuthorityRole ?? "client_it_data_owner",
      ownerUserId: options?.engagementMeta?.ownerUserId ?? "user-consultant-lin",
      ownerNaturalPersonId: options?.engagementMeta?.ownerNaturalPersonId ?? "np-lin-zhiyuan",
      reviewerUserId: options?.engagementMeta?.reviewerUserId ?? "user-sponsor-chen",
      reviewerNaturalPersonId: options?.engagementMeta?.reviewerNaturalPersonId ?? "np-chen-ya",
      backupReviewerUserId: options?.engagementMeta?.backupReviewerUserId ?? "user-deputy-zhou",
      clientLeadUserId: options?.engagementMeta?.clientLeadUserId ?? "user-sponsor-chen",
    },
  };
}

export function loadOrInitializeLocalBrainEnvelope(projectId: string): LocalBrainStoreEnvelope {
  const key = localBrainStorageKey(projectId);
  const raw = readRawStorage(key);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as LocalBrainStoreEnvelope;
      if (parsed && parsed.version === 1 && parsed.current) {
        return parsed;
      }
    } catch {
      // Corrupt local cache falls through to clean initialization.
    }
  }
  const fresh = createInitialLocalBrainEnvelope(projectId);
  writeRawStorage(key, JSON.stringify(fresh));
  return fresh;
}

export function saveLocalBrainEnvelope(projectId: string, next: LocalBrainStoreEnvelope): LocalBrainStoreEnvelope {
  writeRawStorage(localBrainStorageKey(projectId), JSON.stringify(next));
  return next;
}

export function appendSnapshotEvent(
  envelope: LocalBrainStoreEnvelope,
  nextCurrentWithoutSeq: Omit<ProjectBrainReadModel, "latestSeq">,
  eventMeta: {
    kind: z.infer<typeof projectBrain.ProjectBrainEventKind>;
    actorId: string;
    entityId: string;
    rev?: number;
    payload?: Record<string, unknown>;
  },
): { envelope: LocalBrainStoreEnvelope; event: ProjectBrainEventEnvelope } {
  const nextSeq = envelope.current.latestSeq + 1;
  const nowIso = new Date().toISOString();
  const nextModel = recomputeReadModelProjections({
    ...nextCurrentWithoutSeq,
    latestSeq: nextSeq,
  });
  const event: ProjectBrainEventEnvelope = {
    id: `evt-${envelope.current.projectId}-${nextSeq}`,
    projectId: envelope.current.projectId,
    boardId: envelope.current.boardId,
    seq: nextSeq,
    kind: eventMeta.kind,
    actorId: eventMeta.actorId,
    at: nowIso,
    entityId: eventMeta.entityId,
    rev: eventMeta.rev ?? 1,
    payload: eventMeta.payload ?? {},
    causationId: null,
    visibility: "joint_project_room",
    requiredGrantPurpose: "joint_delivery",
  };

  const historyEntries = Object.entries(envelope.historyBySeq);
  const trimmedHistory: Record<string, ProjectBrainReadModel> = {};
  const keepFrom = Math.max(0, historyEntries.length - 48);
  for (let i = keepFrom; i < historyEntries.length; i += 1) {
    const [k, v] = historyEntries[i]!;
    trimmedHistory[k] = v;
  }
  trimmedHistory[String(nextSeq)] = nextModel;

  const updated: LocalBrainStoreEnvelope = {
    ...envelope,
    current: nextModel,
    historyBySeq: trimmedHistory,
    events: [...envelope.events, event],
  };
  return { envelope: updated, event };
}

export function applyBoardCommandsLocally(
  projectId: string,
  boardId: string,
  commands: readonly BoardCommand[],
  actor: BrainActorContext = DEFAULT_BRAIN_ACTOR,
): { boardId: string; appliedSeq: number; events: ProjectBrainEventEnvelope[] } {
  let env = loadOrInitializeLocalBrainEnvelope(projectId);
  const appliedEvents: ProjectBrainEventEnvelope[] = [];

  for (const cmd of commands) {
    const nowIso = new Date().toISOString();
    const cur = env.current;

    if (cmd.op === "create_note") {
      const created: BoardNote = {
        id: cmd.noteId,
        boardId,
        projectId,
        kind: cmd.kind,
        title: cmd.title,
        preview: cmd.preview || cmd.body.slice(0, 140),
        body: cmd.body,
        x: cmd.x,
        y: cmd.y,
        width: cmd.width ?? projectBrain.A1_NOTE_DEFAULT_WIDTH,
        height: cmd.height ?? projectBrain.A1_NOTE_DEFAULT_HEIGHT,
        rotationDeg: cmd.rotationDeg ?? 0,
        sheetIndex: cmd.sheetIndex ?? 0,
        authorId: actor.userId,
        authorDisplayName: actor.displayName,
        visibility: cmd.visibility,
        rev: 1,
        archivedAt: null,
        evidenceRefs: cmd.evidenceRefs ?? [],
        sourceRevLinks: cmd.sourceRevLinks ?? [],
        voteUserIds: [],
        commentCount: 0,
        openBlockingObjectionCount: 0,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      const res = appendSnapshotEvent(
        env,
        { ...cur, notes: [...cur.notes, created] },
        { kind: "board.note_created", actorId: actor.userId, entityId: created.id, rev: 1, payload: { kind: created.kind, title: created.title } },
      );
      env = res.envelope;
      appliedEvents.push(res.event);
    } else if (cmd.op === "update_note") {
      const existing = cur.notes.find((n) => n.id === cmd.noteId);
      if (!existing) throwBrainApiError(404, "NOT_FOUND");
      const nextRev = existing.rev + 1;
      const updatedNote: BoardNote = {
        ...existing,
        kind: cmd.kind ?? existing.kind,
        title: cmd.title ?? existing.title,
        preview: cmd.preview ?? (cmd.body !== undefined ? cmd.body.slice(0, 140) : existing.preview),
        body: cmd.body ?? existing.body,
        visibility: cmd.visibility ?? existing.visibility,
        evidenceRefs: cmd.evidenceRefs ?? existing.evidenceRefs,
        sourceRevLinks: cmd.sourceRevLinks ?? existing.sourceRevLinks,
        rev: nextRev,
        updatedAt: nowIso,
      };
      const res = appendSnapshotEvent(
        env,
        { ...cur, notes: cur.notes.map((n) => (n.id === cmd.noteId ? updatedNote : n)) },
        { kind: "board.note_updated", actorId: actor.userId, entityId: updatedNote.id, rev: nextRev, payload: { title: updatedNote.title } },
      );
      env = res.envelope;
      appliedEvents.push(res.event);
    } else if (cmd.op === "move_note") {
      const existing = cur.notes.find((n) => n.id === cmd.noteId);
      if (!existing) throwBrainApiError(404, "NOT_FOUND");
      const nextRev = existing.rev + 1;
      const movedNote: BoardNote = {
        ...existing,
        x: cmd.x,
        y: cmd.y,
        width: cmd.width ?? existing.width,
        height: cmd.height ?? existing.height,
        rotationDeg: cmd.rotationDeg ?? existing.rotationDeg,
        sheetIndex: cmd.sheetIndex ?? existing.sheetIndex,
        rev: nextRev,
        updatedAt: nowIso,
      };
      const res = appendSnapshotEvent(
        env,
        { ...cur, notes: cur.notes.map((n) => (n.id === cmd.noteId ? movedNote : n)) },
        { kind: "board.note_moved", actorId: actor.userId, entityId: movedNote.id, rev: nextRev, payload: { x: cmd.x, y: cmd.y } },
      );
      env = res.envelope;
      appliedEvents.push(res.event);
    } else if (cmd.op === "archive_note") {
      const existing = cur.notes.find((n) => n.id === cmd.noteId);
      if (!existing) throwBrainApiError(404, "NOT_FOUND");
      const nextRev = existing.rev + 1;
      const archived: BoardNote = { ...existing, archivedAt: nowIso, rev: nextRev, updatedAt: nowIso };
      const res = appendSnapshotEvent(
        env,
        { ...cur, notes: cur.notes.map((n) => (n.id === cmd.noteId ? archived : n)) },
        { kind: "board.note_archived", actorId: actor.userId, entityId: archived.id, rev: nextRev },
      );
      env = res.envelope;
      appliedEvents.push(res.event);
    } else if (cmd.op === "create_edge") {
      const sourceNote = cur.notes.find((n) => n.id === cmd.fromNoteId);
      const resolvedRev = cmd.kind === "reference" ? (cmd.sourceRev ?? sourceNote?.rev ?? 1) : null;
      const candidate = { kind: cmd.kind, fromNoteId: cmd.fromNoteId, toNoteId: cmd.toNoteId, sourceRev: resolvedRev };
      const valid = projectBrain.validateBoardEdge(candidate, cur.edges);
      if (!valid.valid) {
        throw new ApiError(400, valid.reason, { reasonCode: valid.reason });
      }
      const edge: BoardEdge =
        cmd.kind === "reference"
          ? {
              id: cmd.edgeId,
              boardId,
              projectId,
              kind: "reference",
              fromNoteId: cmd.fromNoteId,
              toNoteId: cmd.toNoteId,
              sourceRev: resolvedRev ?? 1,
              label: cmd.label ?? `rev#${resolvedRev ?? 1}`,
              createdBy: actor.userId,
              createdAt: nowIso,
            }
          : {
              id: cmd.edgeId,
              boardId,
              projectId,
              kind: cmd.kind,
              fromNoteId: cmd.fromNoteId,
              toNoteId: cmd.toNoteId,
              label: cmd.label ?? null,
              createdBy: actor.userId,
              createdAt: nowIso,
            };
      const res = appendSnapshotEvent(
        env,
        { ...cur, edges: [...cur.edges, edge] },
        { kind: "board.edge_created", actorId: actor.userId, entityId: edge.id, payload: { kind: edge.kind } },
      );
      env = res.envelope;
      appliedEvents.push(res.event);
    } else if (cmd.op === "remove_edge") {
      const res = appendSnapshotEvent(
        env,
        { ...cur, edges: cur.edges.filter((e) => e.id !== cmd.edgeId) },
        { kind: "board.edge_removed", actorId: actor.userId, entityId: cmd.edgeId },
      );
      env = res.envelope;
      appliedEvents.push(res.event);
    } else if (cmd.op === "add_comment") {
      const comment = {
        id: cmd.commentId,
        noteId: cmd.noteId,
        boardId,
        projectId,
        authorId: actor.userId,
        authorDisplayName: actor.displayName,
        body: cmd.body,
        pinnedNoteRev: cmd.pinnedNoteRev,
        createdAt: nowIso,
        resolvedAt: null,
      };
      const notes = cur.notes.map((n) => (n.id === cmd.noteId ? { ...n, commentCount: n.commentCount + 1 } : n));
      const res = appendSnapshotEvent(
        env,
        { ...cur, notes, comments: [...cur.comments, comment] },
        { kind: "board.comment_added", actorId: actor.userId, entityId: comment.id },
      );
      env = res.envelope;
      appliedEvents.push(res.event);
    } else if (cmd.op === "record_vote") {
      const existingVote = cur.votes.find((v) => v.noteId === cmd.noteId && v.userId === actor.userId);
      const nextVotes = existingVote
        ? cur.votes.filter((v) => !(v.noteId === cmd.noteId && v.userId === actor.userId))
        : projectBrain.recordNoteVote(cur.votes, {
            noteId: cmd.noteId,
            boardId,
            projectId,
            userId: actor.userId,
            createdAt: nowIso,
          }).votes;
      const nextNotes = cur.notes.map((n) => {
        if (n.id !== cmd.noteId) return n;
        const voteUserIds = nextVotes.filter((v) => v.noteId === cmd.noteId).map((v) => v.userId);
        // Votes NEVER auto-promote any note kind to decision.
        return { ...n, voteUserIds };
      });
      const res = appendSnapshotEvent(
        env,
        { ...cur, votes: nextVotes, notes: nextNotes },
        { kind: "board.vote_recorded", actorId: actor.userId, entityId: cmd.noteId, payload: { toggledOn: !existingVote } },
      );
      env = res.envelope;
      appliedEvents.push(res.event);
    } else if (cmd.op === "raise_blocking_objection") {
      const objection = {
        id: cmd.objectionId,
        projectId,
        boardId,
        targetKind: cmd.targetKind,
        targetId: cmd.targetId,
        status: "open" as const,
        reason: cmd.reason,
        raisedByUserId: actor.userId,
        backupApproverUserId: cmd.backupApproverUserId,
        ownerUserId: cmd.ownerUserId,
        ownerResponse: null,
        ownerRespondedAt: null,
        resolvedByUserId: null,
        resolutionSummary: null,
        createdAt: nowIso,
        resolvedAt: null,
      };
      const notes =
        cmd.targetKind === "note"
          ? cur.notes.map((n) =>
              n.id === cmd.targetId ? { ...n, openBlockingObjectionCount: n.openBlockingObjectionCount + 1 } : n,
            )
          : cur.notes;
      const stepRuns =
        cmd.targetKind === "brain_step"
          ? cur.stepRuns.map((s) =>
              s.brainStepCode === cmd.targetId
                ? { ...s, openBlockingObjectionCount: s.openBlockingObjectionCount + 1 }
                : s,
            )
          : cur.stepRuns;
      const res = appendSnapshotEvent(
        env,
        { ...cur, notes, stepRuns, blockingObjections: [...cur.blockingObjections, objection] },
        { kind: "board.objection_raised", actorId: actor.userId, entityId: objection.id, payload: { targetId: cmd.targetId } },
      );
      env = res.envelope;
      appliedEvents.push(res.event);
    } else if (cmd.op === "respond_blocking_objection") {
      const existing = cur.blockingObjections.find((o) => o.id === cmd.objectionId);
      if (!existing) throwBrainApiError(404, "NOT_FOUND");
      const updatedObj = {
        ...existing,
        status: "owner_responded" as const,
        ownerResponse: cmd.ownerResponse,
        ownerRespondedAt: nowIso,
      };
      const res = appendSnapshotEvent(
        env,
        { ...cur, blockingObjections: cur.blockingObjections.map((o) => (o.id === cmd.objectionId ? updatedObj : o)) },
        { kind: "board.objection_responded", actorId: actor.userId, entityId: updatedObj.id },
      );
      env = res.envelope;
      appliedEvents.push(res.event);
    } else if (cmd.op === "resolve_blocking_objection") {
      const existing = cur.blockingObjections.find((o) => o.id === cmd.objectionId);
      if (!existing) throwBrainApiError(404, "NOT_FOUND");
      const decision = projectBrain.canResolveBlockingObjection({
        objection: existing,
        actorUserId: actor.userId,
        actorRole: actor.role,
      });
      if (!decision.allowed) {
        throwBrainApiError(403, decision.errorCode);
      }
      const resolvedObj = {
        ...existing,
        status: "resolved" as const,
        resolvedByUserId: actor.userId,
        resolutionSummary: cmd.resolutionSummary,
        resolvedAt: nowIso,
      };
      const notes =
        existing.targetKind === "note"
          ? cur.notes.map((n) =>
              n.id === existing.targetId
                ? { ...n, openBlockingObjectionCount: Math.max(0, n.openBlockingObjectionCount - 1) }
                : n,
            )
          : cur.notes;
      const stepRuns =
        existing.targetKind === "brain_step"
          ? cur.stepRuns.map((s) =>
              s.brainStepCode === existing.targetId
                ? { ...s, openBlockingObjectionCount: Math.max(0, s.openBlockingObjectionCount - 1) }
                : s,
            )
          : cur.stepRuns;
      const res = appendSnapshotEvent(
        env,
        { ...cur, notes, stepRuns, blockingObjections: cur.blockingObjections.map((o) => (o.id === cmd.objectionId ? resolvedObj : o)) },
        { kind: "board.objection_resolved", actorId: actor.userId, entityId: resolvedObj.id },
      );
      env = res.envelope;
      appliedEvents.push(res.event);
    }
  }

  saveLocalBrainEnvelope(projectId, env);
  return { boardId, appliedSeq: env.current.latestSeq, events: appliedEvents };
}

export { throwBrainApiError, recomputeReadModelProjections };
