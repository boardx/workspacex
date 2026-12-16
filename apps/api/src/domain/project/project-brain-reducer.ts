/**
 * Project Brain v1.0 pure domain reducer, deterministic digest calculators,
 * constrained AI context synthesizer, and permission-intersection time-travel projector.
 *
 * Onion architecture (domain layer): depends strictly on @repo/contracts and node:crypto.
 */
import { createHash } from "node:crypto";
import { projectBrain as PB } from "@repo/contracts";
import { S00_STEP_CONTRACT_BY_CODE } from "@repo/contracts/project-brain-s00";

export const PROJECT_BRAIN_CHECKPOINT_INTERVAL = 200 as const;

export const HTTP_STATUS_BY_BRAIN_ERROR: Readonly<Record<PB.ProjectBrainErrorCode, number>> = {
  SELF_REVIEW: 403, HUMAN_ONLY_AI_FORBIDDEN: 403, SCOPE_WIDENING_FORBIDDEN: 403,
  DUAL_SIGNATURE_REQUIRED: 403, DIGEST_MISMATCH: 403, NOT_FOUND: 404, KEY_REUSED: 409,
  REV_CHANGED: 412, MISSING_EVIDENCE: 422, INVALID_DAG_DEPENDENCY: 422,
  BLOCKING_OBJECTION_OPEN: 422, BLIND_DRILL_INCOMPLETE: 422, BUDGET_LIMIT: 429, TEMP_UNAVAILABLE: 503,
};

export class ProjectBrainDomainError extends Error {
  readonly code: PB.ProjectBrainErrorCode;
  readonly httpStatus: number;
  readonly details?: Readonly<Record<string, unknown>>;

  constructor(code: PB.ProjectBrainErrorCode, details?: Readonly<Record<string, unknown>>, httpStatusOverride?: number) {
    super(PB.PROJECT_BRAIN_ERROR_MESSAGES[code].en);
    this.name = "ProjectBrainDomainError";
    this.code = code;
    this.httpStatus = httpStatusOverride ?? HTTP_STATUS_BY_BRAIN_ERROR[code];
    this.details = details;
  }
}

/* ── Canonical Digests ────────────────────────────────────────────────────── */

function canonicalizeValue(value: unknown): unknown {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(canonicalizeValue);
  const record = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(record).sort()) {
    if (record[key] !== undefined) out[key] = canonicalizeValue(record[key]);
  }
  return out;
}

export function computeCanonicalPayloadDigest(payload: unknown): string {
  return createHash("sha256").update(JSON.stringify(canonicalizeValue(payload))).digest("hex");
}

export function computeArtifactContentDigest(
  contentMarkdown: string,
  evidenceRefs: readonly Pick<PB.EvidenceRef, "sourceKind" | "assetId" | "assetRev" | "spanLocator" | "sha256Checksum">[],
): string {
  const citations = [...evidenceRefs]
    .map((r) => ({ sourceKind: r.sourceKind, assetId: r.assetId, assetRev: r.assetRev, spanLocator: r.spanLocator, sha256Checksum: r.sha256Checksum }))
    .sort((a, b) =>
      `${a.sourceKind}:${a.assetId}:${a.assetRev}:${a.spanLocator}:${a.sha256Checksum}`.localeCompare(
        `${b.sourceKind}:${b.assetId}:${b.assetRev}:${b.spanLocator}:${b.sha256Checksum}`,
      ),
    );
  return createHash("sha256").update(JSON.stringify({ contentMarkdown, citations })).digest("hex");
}

export interface ProjectBrainValueObservationCheckpoint {
  readonly milestone: "D+7" | "D+30" | "D+90";
  readonly grossHoursSaved: number;
  readonly humanReviewHours: number;
  readonly exceptionReworkHours: number;
  readonly inferenceCostEquivalentHours: number;
  readonly netHoursSaved: number;
}

export interface ProjectBrainValueObservationLedger {
  readonly baselineStepCode: "02.3";
  readonly checkpoints: readonly [
    ProjectBrainValueObservationCheckpoint,
    ProjectBrainValueObservationCheckpoint,
    ProjectBrainValueObservationCheckpoint,
  ];
}

export function buildNetHoursValueCheckpoint(input: {
  readonly milestone: "D+7" | "D+30" | "D+90";
  readonly grossHoursSaved: number;
  readonly humanReviewHours: number;
  readonly exceptionReworkHours: number;
  readonly inferenceCostEquivalentHours: number;
}): ProjectBrainValueObservationCheckpoint {
  const netHoursSaved = Number(
    (input.grossHoursSaved - input.humanReviewHours - input.exceptionReworkHours - input.inferenceCostEquivalentHours).toFixed(2),
  );
  return { ...input, netHoursSaved };
}

export function computeReleasePacketDigest(input: {
  readonly projectId: string;
  readonly releaseId: string;
  readonly artifactDigests: readonly string[];
  readonly firstWaveSampleLimit: number;
  readonly rollbackPlanRef: string;
  readonly windowOpensAt: string;
  readonly windowClosesAt: string;
}): string {
  return computeCanonicalPayloadDigest({ ...input, artifactDigests: [...input.artifactDigests].sort() });
}

export function computeHandoverPacketDigest(input: {
  readonly projectId: string;
  readonly handoverId: string;
  readonly blindDrillArtifactId: string;
  readonly blindDrillDigest: string;
  readonly transferredAssetIds: readonly string[];
  readonly valueLedger: ProjectBrainValueObservationLedger;
}): string {
  return computeCanonicalPayloadDigest({ ...input, transferredAssetIds: [...input.transferredAssetIds].sort() });
}

/* ── Domain Aggregate Records ─────────────────────────────────────────────── */

export interface ProjectBrainActorGrant {
  readonly userId: string;
  readonly naturalPersonId: string;
  readonly displayName: string;
  readonly role: PB.ProjectBrainRole;
  readonly allowedBoundaries: readonly PB.CollaborationBoundary[];
  readonly allowedPurposes: readonly PB.GrantPurpose[];
  readonly hasReleaseExecutionGrant: boolean;
  readonly isExternalConsultant: boolean;
}

export function isClientBrainRole(role: PB.ProjectBrainRole): boolean {
  return role === "sponsor_business_lead" || role === "frontline_backup" || role === "client_it_data_owner" || role === "qa_training_finance";
}

export function isExternalConsultantBrainRole(role: PB.ProjectBrainRole): boolean {
  return role === "partner_consultant" || role === "fde";
}

export function defaultAllowedBoundariesForRole(role: PB.ProjectBrainRole): readonly PB.CollaborationBoundary[] {
  if (isExternalConsultantBrainRole(role)) return ["consulting_internal", "joint_project_room", "client_operations"];
  if (isClientBrainRole(role)) return ["joint_project_room", "client_operations"];
  return ["consulting_internal"];
}

export interface ProjectBrainBlindDrillScorecard {
  readonly primaryPassed: number;
  readonly primaryTotal: number;
  readonly backupPassed: number;
  readonly backupTotal: number;
  readonly consultantHintsUsed: number;
  readonly aiCallsUsed: number;
}

export interface ProjectBrainArtifactRevisionRecord {
  readonly artifactId: string;
  readonly artifactRev: number;
  readonly projectId: string;
  readonly brainStepCode: PB.BrainStepCode;
  readonly title: PB.BilingualText;
  readonly format: "markdown" | "canvas_snapshot" | "structured_sheet" | "packet";
  readonly contentMarkdown: string;
  readonly contentDigest: string;
  readonly evidenceRefs: PB.EvidenceRef[];
  readonly sourceNoteIds: string[];
  readonly visibility: PB.CollaborationBoundary;
  readonly authorId: string;
  readonly blindDrillScorecard: ProjectBrainBlindDrillScorecard | null;
  readonly createdAt: string;
}

export interface ProjectBrainSubmissionRecord {
  readonly submissionId: string;
  readonly projectId: string;
  readonly brainStepCode: PB.BrainStepCode;
  readonly attempt: number;
  readonly deliverableArtifactId: string;
  readonly deliverableArtifactRev: number;
  readonly deliverableDigest: string;
  readonly evidenceRefs: PB.EvidenceRef[];
  readonly submissionNote: string;
  readonly submitterUserId: string;
  readonly submitterNaturalPersonId: string;
  readonly submittedAt: string;
  readonly status: "pending" | "accepted" | "returned";
  readonly reviewerUserId: string | null;
  readonly reviewerNaturalPersonId: string | null;
  readonly decision: "accept" | "return" | null;
  readonly rationale: string | null;
  readonly decidedAt: string | null;
}

export interface ProjectBrainConflictJuxtaposition {
  readonly leftNoteId: string;
  readonly leftRev: number;
  readonly rightNoteId: string;
  readonly rightRev: number;
  readonly summary: string;
}

export interface ProjectBrainAiCitation {
  readonly noteId: string;
  readonly noteRev: number;
  readonly evidenceRefs: PB.EvidenceRef[];
}

export interface ProjectBrainAiRunRecord {
  readonly aiRunId: string;
  readonly projectId: string;
  readonly boardId: string;
  readonly brainStepCode: PB.BrainStepCode;
  readonly mode: PB.AiRunMode;
  readonly scope: PB.AiRunScope;
  readonly pickedNoteIds: string[];
  readonly retrievedNoteIds: string[];
  readonly instruction: string;
  readonly boundary: PB.CollaborationBoundary;
  readonly draftVisibility: "private_draft";
  readonly draftNoteId: string;
  readonly synthesisMarkdown: string;
  readonly citations: ProjectBrainAiCitation[];
  readonly conflictsJuxtaposed: ProjectBrainConflictJuxtaposition[];
  readonly actorId: string;
  readonly createdAt: string;
}

export interface ProjectBrainTerminalRollbackReceipt {
  readonly terminalId: string;
  readonly rolledBackAt: string;
  readonly elapsedSeconds: number;
  readonly receiptRef: string;
  readonly verifiedWithinFiveMinutes: boolean;
}

export interface ProjectBrainStagedReleasePacket {
  readonly releaseId: string;
  readonly packetDigest: string;
  readonly businessSignerUserId: string | null;
  readonly businessSignedDigest: string | null;
  readonly itSignerUserId: string | null;
  readonly itSignedDigest: string | null;
  readonly authorizedExecutorUserIds: string[];
  readonly quotaSampleCap: number;
  readonly windowOpensAt: string;
  readonly windowClosesAt: string;
  readonly rollbackPlanRef: string;
}

export interface ProjectBrainReleaseExecutionRecord {
  readonly releaseId: string;
  readonly projectId: string;
  readonly brainStepCode: "08.3";
  readonly packetDigest: string;
  readonly businessSignoffUserId: string;
  readonly itSignoffUserId: string;
  readonly executedByUserId: string;
  readonly rollbackPlanRef: string;
  readonly firstWaveSampleLimit: number;
  readonly state: "active" | "accepted" | "stopped";
  readonly anomalyReason: string | null;
  readonly manualTicketFallbackId: string | null;
  readonly terminalRollbackReceipts: ProjectBrainTerminalRollbackReceipt[];
  readonly executedAt: string;
  readonly stoppedAt: string | null;
}

export interface ProjectBrainStagedHandoverPacket {
  readonly handoverId: string;
  readonly handoverDigest: string;
  readonly blindDrillArtifactId: string;
  readonly blindDrillDigest: string;
  readonly transferredAssetIds: string[];
  readonly assetNewOwnerUserId: string;
  readonly clientBusinessSignerUserId: string | null;
  readonly clientBusinessSignedDigest: string | null;
  readonly clientItSignerUserId: string | null;
  readonly clientItSignedDigest: string | null;
  readonly valueLedger: ProjectBrainValueObservationLedger;
}

export interface ProjectBrainHandoverCompletionRecord {
  readonly handoverId: string;
  readonly projectId: string;
  readonly brainStepCode: "09.3";
  readonly handoverDigest: string;
  readonly blindDrillArtifactId: string;
  readonly blindDrillDigest: string;
  readonly clientBusinessSignerUserId: string;
  readonly clientItSignerUserId: string;
  readonly consultantPrivilegesRevoked: true;
  readonly revokedExternalUserIds: string[];
  readonly transferredAssetIds: string[];
  readonly assetNewOwnerUserId: string;
  readonly valueLedger: ProjectBrainValueObservationLedger;
  readonly exportedBlankTemplate: PB.BlankMethodTemplate;
  readonly resultingBoundary: "client_operations";
  readonly completedAt: string;
}

export interface ProjectBrainNoteMetadata {
  readonly authorRole: PB.ProjectBrainRole;
  readonly createdBoundary: PB.CollaborationBoundary;
  readonly verbatimExcerpts: string[];
}

export interface ProjectBrainSnapshotState {
  bootstrapped: boolean;
  projectId: string;
  boardId: string;
  industryPackCode: string;
  presetKey: PB.MethodPlanPresetKey | null;
  planRev: number;
  latestSeq: number;
  title: PB.BilingualText;
  activeBoundary: PB.CollaborationBoundary;
  boardSheetCount: number;
  consultantPrivilegesRevoked: boolean;
  selectedStepCodes: PB.BrainStepCode[];
  assignmentsByCode: Record<string, PB.StepRoleAssignment>;
  stepRunsByCode: Record<string, PB.BrainStepRun>;
  notesById: Record<string, PB.BoardNote>;
  noteMetaById: Record<string, ProjectBrainNoteMetadata>;
  noteOrder: string[];
  edgesById: Record<string, PB.BoardEdge>;
  edgeOrder: string[];
  commentsById: Record<string, PB.NoteComment>;
  commentOrder: string[];
  votes: PB.NoteVote[];
  objectionsById: Record<string, PB.BlockingObjection>;
  objectionOrder: string[];
  artifactLatestRevById: Record<string, number>;
  artifactIdByStepCode: Record<string, string>;
  artifactRevisionsByKey: Record<string, ProjectBrainArtifactRevisionRecord>;
  submissionsById: Record<string, ProjectBrainSubmissionRecord>;
  aiRunsById: Record<string, ProjectBrainAiRunRecord>;
  releasesById: Record<string, ProjectBrainReleaseExecutionRecord>;
  handoversById: Record<string, ProjectBrainHandoverCompletionRecord>;
  revokedAssetIds: Record<string, string>;
  revokedExternalUserIds: Record<string, string>;
}

export interface ProjectBrainCheckpointRecord {
  readonly projectId: string;
  readonly atSeq: number;
  readonly snapshot: ProjectBrainSnapshotState;
  readonly snapshotDigest: string;
  readonly createdAt: string;
}

export function createEmptyProjectBrainState(projectId: string): ProjectBrainSnapshotState {
  return {
    bootstrapped: false, projectId, boardId: `brd_${projectId}`, industryPackCode: "S00",
    presetKey: null, planRev: 0, latestSeq: 0,
    title: { zh: "Uninitialized", en: "Uninitialized Project Brain" },
    activeBoundary: "joint_project_room", boardSheetCount: 1, consultantPrivilegesRevoked: false,
    selectedStepCodes: [], assignmentsByCode: {}, stepRunsByCode: {}, notesById: {}, noteMetaById: {},
    noteOrder: [], edgesById: {}, edgeOrder: [], commentsById: {}, commentOrder: [], votes: [],
    objectionsById: {}, objectionOrder: [], artifactLatestRevById: {}, artifactIdByStepCode: {},
    artifactRevisionsByKey: {}, submissionsById: {}, aiRunsById: {}, releasesById: {}, handoversById: {},
    revokedAssetIds: {}, revokedExternalUserIds: {},
  };
}

export function cloneProjectBrainState(state: ProjectBrainSnapshotState): ProjectBrainSnapshotState {
  return structuredClone(state);
}

export function synthesizeDefaultStepAssignments(selectedStepCodes: readonly PB.BrainStepCode[]): PB.StepRoleAssignment[] {
  return selectedStepCodes.map((brainStepCode) => {
    const spec = S00_STEP_CONTRACT_BY_CODE[brainStepCode];
    const backupRole: PB.ProjectBrainRole = spec.ownerRole === "frontline_backup" ? "partner_consultant" : "frontline_backup";
    return {
      brainStepCode,
      ownerUserId: `user_${spec.ownerRole}`, ownerNaturalPersonId: `person_${spec.ownerRole}`, ownerRole: spec.ownerRole,
      reviewerUserId: `user_${spec.reviewerRole}`, reviewerNaturalPersonId: `person_${spec.reviewerRole}`, reviewerRole: spec.reviewerRole,
      backupOwnerUserId: `user_backup_${backupRole}`, backupRole,
    };
  });
}

export function areDirectUpstreamsAccepted(
  brainStepCode: PB.BrainStepCode,
  selectedSet: ReadonlySet<PB.BrainStepCode>,
  stepRunsByCode: Readonly<Record<string, PB.BrainStepRun>>,
): boolean {
  const upstreams = PB.getDirectUpstreamStepCodes(brainStepCode).filter((c) => selectedSet.has(c));
  return upstreams.every((up) => stepRunsByCode[up]?.state === "accepted");
}

function makeInitialStepRun(code: PB.BrainStepCode, assignment: PB.StepRoleAssignment, hasUpstreams: boolean, at: string): PB.BrainStepRun {
  return {
    brainStepCode: code, state: hasUpstreams ? "blocked" : "ready", attempt: 0,
    ownerUserId: assignment.ownerUserId, ownerNaturalPersonId: assignment.ownerNaturalPersonId, ownerRole: assignment.ownerRole,
    reviewerUserId: assignment.reviewerUserId, reviewerNaturalPersonId: assignment.reviewerNaturalPersonId, reviewerRole: assignment.reviewerRole,
    backupOwnerUserId: assignment.backupOwnerUserId, submitterNaturalPersonId: null, acceptedByNaturalPersonId: null,
    latestSubmissionId: null, deliverableArtifactId: null, deliverableArtifactRev: null,
    openBlockingObjectionCount: 0, evidenceRefs: [], updatedAt: at,
  };
}

function reconcileDownstreamReadinessMutating(state: ProjectBrainSnapshotState, at: string): void {
  const selectedSet = new Set<PB.BrainStepCode>(state.selectedStepCodes);
  for (const code of state.selectedStepCodes) {
    const run = state.stepRunsByCode[code];
    if (!run) continue;
    const readyNow = areDirectUpstreamsAccepted(code, selectedSet, state.stepRunsByCode);
    if (run.state === "blocked" && readyNow) state.stepRunsByCode[code] = { ...run, state: "ready", updatedAt: at };
    else if (run.state === "ready" && !readyNow) state.stepRunsByCode[code] = { ...run, state: "blocked", updatedAt: at };
  }
}

/* ── Pure Monotonic Event Reducer (O(1) per event) ────────────────────────── */

function artifactRevisionKey(artifactId: string, artifactRev: number): string {
  return `${artifactId}@${artifactRev}`;
}

function scrubEvidenceRefs(refs: readonly PB.EvidenceRef[], revokedAssetIds: Readonly<Record<string, string>>): PB.EvidenceRef[] {
  return refs.map((ref) => {
    const revokedAt = ref.revokedAt ?? revokedAssetIds[ref.assetId] ?? null;
    return revokedAt !== null ? { ...ref, excerptPreview: "", revokedAt } : { ...ref };
  });
}

export function applyProjectBrainEventMutating(state: ProjectBrainSnapshotState, event: PB.ProjectBrainEventEnvelope): void {
  if (event.seq !== state.latestSeq + 1) {
    throw new Error(`Non-monotonic Project Brain event sequence: expected ${state.latestSeq + 1}, got ${event.seq}`);
  }
  const p = event.payload as Record<string, unknown>;

  switch (event.kind) {
    case "engagement.bootstrapped": {
      const selectedStepCodes = p.selectedStepCodes as PB.BrainStepCode[];
      const assignments = p.assignments as PB.StepRoleAssignment[];
      state.bootstrapped = true;
      state.projectId = event.projectId;
      state.boardId = (p.boardId as string) ?? event.boardId ?? state.boardId;
      state.industryPackCode = (p.industryPackCode as string) ?? "S00";
      state.presetKey = (p.presetKey as PB.MethodPlanPresetKey | null) ?? null;
      state.planRev = (p.planRev as number) ?? 1;
      state.title = p.title as PB.BilingualText;
      state.activeBoundary = p.defaultBoundary as PB.CollaborationBoundary;
      state.selectedStepCodes = [...selectedStepCodes];
      state.assignmentsByCode = {};
      state.stepRunsByCode = {};
      const selectedSet = new Set<PB.BrainStepCode>(selectedStepCodes);
      for (const a of assignments) state.assignmentsByCode[a.brainStepCode] = { ...a };
      for (const code of selectedStepCodes) {
        const hasUpstreams = PB.getDirectUpstreamStepCodes(code).some((up) => selectedSet.has(up));
        state.stepRunsByCode[code] = makeInitialStepRun(code, state.assignmentsByCode[code]!, hasUpstreams, event.at);
      }
      break;
    }

    case "plan.published": {
      const selectedStepCodes = p.selectedStepCodes as PB.BrainStepCode[];
      const assignments = p.assignments as PB.StepRoleAssignment[];
      state.planRev = p.planRev as number;
      state.presetKey = (p.presetKey as PB.MethodPlanPresetKey | null) ?? null;
      state.selectedStepCodes = [...selectedStepCodes];
      const nextAssignments: Record<string, PB.StepRoleAssignment> = {};
      for (const a of assignments) nextAssignments[a.brainStepCode] = { ...a };
      state.assignmentsByCode = nextAssignments;

      const nextStepRuns: Record<string, PB.BrainStepRun> = {};
      const selectedSet = new Set<PB.BrainStepCode>(selectedStepCodes);
      for (const code of selectedStepCodes) {
        const a = nextAssignments[code]!;
        const existing = state.stepRunsByCode[code];
        nextStepRuns[code] = existing
          ? {
              ...existing,
              ownerUserId: a.ownerUserId, ownerNaturalPersonId: a.ownerNaturalPersonId, ownerRole: a.ownerRole,
              reviewerUserId: a.reviewerUserId, reviewerNaturalPersonId: a.reviewerNaturalPersonId, reviewerRole: a.reviewerRole,
              backupOwnerUserId: a.backupOwnerUserId, updatedAt: event.at,
            }
          : makeInitialStepRun(code, a, PB.getDirectUpstreamStepCodes(code).some((up) => selectedSet.has(up)), event.at);
      }
      state.stepRunsByCode = nextStepRuns;
      reconcileDownstreamReadinessMutating(state, event.at);
      break;
    }

    case "board.note_created": {
      const note = p.note as PB.BoardNote;
      const authorRole = (p.authorRole as PB.ProjectBrainRole | undefined) ?? "partner_consultant";
      const createdBoundary = (p.createdBoundary as PB.CollaborationBoundary | undefined) ?? state.activeBoundary;
      state.notesById[note.id] = {
        ...note, evidenceRefs: [...note.evidenceRefs], sourceRevLinks: [...note.sourceRevLinks], voteUserIds: [...note.voteUserIds],
      };
      state.noteMetaById[note.id] = {
        authorRole, createdBoundary,
        verbatimExcerpts: note.evidenceRefs.map((r) => r.excerptPreview).filter((txt) => txt.length > 0),
      };
      if (!state.noteOrder.includes(note.id)) state.noteOrder.push(note.id);
      if (note.sheetIndex + 1 > state.boardSheetCount) state.boardSheetCount = note.sheetIndex + 1;
      break;
    }

    case "board.note_updated": {
      const existing = state.notesById[event.entityId];
      if (existing) {
        const nextEvidenceRefs = p.evidenceRefs !== undefined ? [...(p.evidenceRefs as PB.EvidenceRef[])] : existing.evidenceRefs;
        const nextSourceRevLinks = p.sourceRevLinks !== undefined ? [...(p.sourceRevLinks as PB.SourceRevLink[])] : existing.sourceRevLinks;
        state.notesById[event.entityId] = {
          ...existing,
          kind: (p.kind as PB.BoardNoteKind | undefined) ?? existing.kind,
          title: (p.title as string | undefined) ?? existing.title,
          preview: (p.preview as string | undefined) ?? existing.preview,
          body: (p.body as string | undefined) ?? existing.body,
          visibility: (p.visibility as PB.BoardNoteVisibility | undefined) ?? existing.visibility,
          evidenceRefs: nextEvidenceRefs, sourceRevLinks: nextSourceRevLinks,
          rev: event.rev, updatedAt: event.at,
        };
        const meta = state.noteMetaById[event.entityId];
        if (meta && p.evidenceRefs !== undefined) {
          state.noteMetaById[event.entityId] = {
            ...meta,
            verbatimExcerpts: [...new Set([...meta.verbatimExcerpts, ...nextEvidenceRefs.map((r) => r.excerptPreview).filter((t) => t.length > 0)])],
          };
        }
      }
      break;
    }

    case "board.note_moved": {
      const existing = state.notesById[event.entityId];
      if (existing) {
        const nextSheetIndex = typeof p.sheetIndex === "number" ? p.sheetIndex : existing.sheetIndex;
        state.notesById[event.entityId] = {
          ...existing,
          x: typeof p.x === "number" ? p.x : existing.x,
          y: typeof p.y === "number" ? p.y : existing.y,
          width: typeof p.width === "number" ? p.width : existing.width,
          height: typeof p.height === "number" ? p.height : existing.height,
          rotationDeg: typeof p.rotationDeg === "number" ? p.rotationDeg : existing.rotationDeg,
          sheetIndex: nextSheetIndex, rev: event.rev, updatedAt: event.at,
        };
        if (nextSheetIndex + 1 > state.boardSheetCount) state.boardSheetCount = nextSheetIndex + 1;
      }
      break;
    }

    case "board.note_archived": {
      const existing = state.notesById[event.entityId];
      if (existing) state.notesById[event.entityId] = { ...existing, archivedAt: event.at, rev: event.rev, updatedAt: event.at };
      break;
    }

    case "board.edge_created": {
      const edge = p.edge as PB.BoardEdge;
      state.edgesById[edge.id] = { ...edge };
      if (!state.edgeOrder.includes(edge.id)) state.edgeOrder.push(edge.id);
      break;
    }

    case "board.edge_removed": {
      delete state.edgesById[event.entityId];
      state.edgeOrder = state.edgeOrder.filter((id) => id !== event.entityId);
      break;
    }

    case "board.comment_added": {
      const comment = p.comment as PB.NoteComment;
      state.commentsById[comment.id] = { ...comment };
      if (!state.commentOrder.includes(comment.id)) state.commentOrder.push(comment.id);
      const targetNote = state.notesById[comment.noteId];
      if (targetNote) state.notesById[comment.noteId] = { ...targetNote, commentCount: targetNote.commentCount + 1, updatedAt: event.at };
      break;
    }

    case "board.vote_recorded": {
      const noteId = p.noteId as string;
      const voterId = p.userId as string;
      if (p.action === "toggled_off") {
        state.votes = state.votes.filter((v) => !(v.noteId === noteId && v.userId === voterId));
      } else {
        const candidate: PB.NoteVote = { noteId, boardId: event.boardId ?? state.boardId, projectId: event.projectId, userId: voterId, createdAt: event.at };
        state.votes = PB.recordNoteVote(state.votes, candidate).votes;
      }
      const targetNote = state.notesById[noteId];
      if (targetNote) {
        state.notesById[noteId] = { ...targetNote, voteUserIds: state.votes.filter((v) => v.noteId === noteId).map((v) => v.userId) };
      }
      break;
    }

    case "board.objection_raised": {
      const obj = p.objection as PB.BlockingObjection;
      state.objectionsById[obj.id] = { ...obj };
      if (!state.objectionOrder.includes(obj.id)) state.objectionOrder.push(obj.id);
      if (obj.targetKind === "note") {
        const note = state.notesById[obj.targetId];
        if (note) state.notesById[obj.targetId] = { ...note, openBlockingObjectionCount: note.openBlockingObjectionCount + 1, updatedAt: event.at };
      } else {
        const run = state.stepRunsByCode[obj.targetId];
        if (run) state.stepRunsByCode[obj.targetId] = { ...run, openBlockingObjectionCount: run.openBlockingObjectionCount + 1, updatedAt: event.at };
      }
      break;
    }

    case "board.objection_responded": {
      const existing = state.objectionsById[event.entityId];
      if (existing) {
        state.objectionsById[event.entityId] = { ...existing, status: "owner_responded", ownerResponse: p.ownerResponse as string, ownerRespondedAt: event.at };
      }
      break;
    }

    case "board.objection_resolved": {
      const existing = state.objectionsById[event.entityId];
      if (existing && existing.status !== "resolved") {
        state.objectionsById[event.entityId] = {
          ...existing, status: "resolved", resolvedByUserId: event.actorId, resolutionSummary: p.resolutionSummary as string, resolvedAt: event.at,
        };
        if (existing.targetKind === "note") {
          const note = state.notesById[existing.targetId];
          if (note) state.notesById[existing.targetId] = { ...note, openBlockingObjectionCount: Math.max(0, note.openBlockingObjectionCount - 1), updatedAt: event.at };
        } else {
          const run = state.stepRunsByCode[existing.targetId];
          if (run) state.stepRunsByCode[existing.targetId] = { ...run, openBlockingObjectionCount: Math.max(0, run.openBlockingObjectionCount - 1), updatedAt: event.at };
        }
      }
      break;
    }

    case "brain_step.state_changed": {
      const code = p.brainStepCode as PB.BrainStepCode;
      const run = state.stepRunsByCode[code];
      if (run) {
        state.stepRunsByCode[code] = { ...run, state: p.toState as PB.BrainStepState, attempt: typeof p.attempt === "number" ? p.attempt : run.attempt, updatedAt: event.at };
        reconcileDownstreamReadinessMutating(state, event.at);
      }
      break;
    }

    case "brain_step.submitted": {
      const sub = p.submission as ProjectBrainSubmissionRecord;
      state.submissionsById[sub.submissionId] = { ...sub, evidenceRefs: [...sub.evidenceRefs] };
      const run = state.stepRunsByCode[sub.brainStepCode];
      if (run) {
        state.stepRunsByCode[sub.brainStepCode] = {
          ...run, state: "submitted", attempt: sub.attempt, submitterNaturalPersonId: sub.submitterNaturalPersonId,
          acceptedByNaturalPersonId: null, latestSubmissionId: sub.submissionId,
          deliverableArtifactId: sub.deliverableArtifactId, deliverableArtifactRev: sub.deliverableArtifactRev,
          evidenceRefs: [...sub.evidenceRefs], updatedAt: event.at,
        };
      }
      break;
    }

    case "brain_step.decided": {
      const submissionId = p.submissionId as string;
      const resultingState = p.resultingState as "accepted" | "returned";
      const reviewerNaturalPersonId = p.reviewerNaturalPersonId as string;
      const existingSub = state.submissionsById[submissionId];
      if (existingSub) {
        state.submissionsById[submissionId] = {
          ...existingSub, status: resultingState, reviewerUserId: p.reviewerUserId as string,
          reviewerNaturalPersonId, decision: p.decision as "accept" | "return", rationale: p.rationale as string, decidedAt: event.at,
        };
        const run = state.stepRunsByCode[existingSub.brainStepCode];
        if (run) {
          state.stepRunsByCode[existingSub.brainStepCode] = {
            ...run, state: resultingState, acceptedByNaturalPersonId: resultingState === "accepted" ? reviewerNaturalPersonId : null, updatedAt: event.at,
          };
          reconcileDownstreamReadinessMutating(state, event.at);
        }
      }
      break;
    }

    case "evidence.source_revoked": {
      const revokedAssetId = p.assetId as string;
      state.revokedAssetIds[revokedAssetId] = event.at;
      for (const noteId of state.noteOrder) {
        const note = state.notesById[noteId];
        if (note && note.evidenceRefs.some((r) => r.assetId === revokedAssetId)) {
          state.notesById[noteId] = { ...note, evidenceRefs: scrubEvidenceRefs(note.evidenceRefs, state.revokedAssetIds), updatedAt: event.at };
        }
      }
      const citations: PB.StepCitationRecord[] = [];
      for (const revRecord of Object.values(state.artifactRevisionsByKey)) {
        if (revRecord.evidenceRefs.some((r) => r.assetId === revokedAssetId)) {
          citations.push({ brainStepCode: revRecord.brainStepCode, assetId: revokedAssetId });
          state.artifactRevisionsByKey[artifactRevisionKey(revRecord.artifactId, revRecord.artifactRev)] = {
            ...revRecord, evidenceRefs: scrubEvidenceRefs(revRecord.evidenceRefs, state.revokedAssetIds),
          };
        }
      }
      const currentRuns = state.selectedStepCodes.map((c) => state.stepRunsByCode[c]).filter((r): r is PB.BrainStepRun => r !== undefined);
      const cascade = PB.propagateSourceRevocation(currentRuns, citations, revokedAssetId);
      for (const nextRun of cascade.steps) {
        state.stepRunsByCode[nextRun.brainStepCode] = {
          ...nextRun,
          evidenceRefs: scrubEvidenceRefs(nextRun.evidenceRefs, state.revokedAssetIds),
          updatedAt: cascade.transitionedStepCodes.includes(nextRun.brainStepCode) ? event.at : nextRun.updatedAt,
        };
      }
      reconcileDownstreamReadinessMutating(state, event.at);
      break;
    }

    case "ai_run.created": {
      const aiRun = p.aiRun as ProjectBrainAiRunRecord;
      state.aiRunsById[aiRun.aiRunId] = structuredClone(aiRun);
      const draftNote = p.draftNote as PB.BoardNote | undefined;
      if (draftNote) {
        state.notesById[draftNote.id] = structuredClone(draftNote);
        state.noteMetaById[draftNote.id] = {
          authorRole: "ai_assistant", createdBoundary: "consulting_internal",
          verbatimExcerpts: draftNote.evidenceRefs.map((r) => r.excerptPreview).filter((txt) => txt.length > 0),
        };
        if (!state.noteOrder.includes(draftNote.id)) state.noteOrder.push(draftNote.id);
      }
      break;
    }

    case "artifact.created": {
      const art = p.artifact as ProjectBrainArtifactRevisionRecord;
      state.artifactLatestRevById[art.artifactId] = art.artifactRev;
      state.artifactIdByStepCode[art.brainStepCode] = art.artifactId;
      state.artifactRevisionsByKey[artifactRevisionKey(art.artifactId, art.artifactRev)] = structuredClone(art);
      break;
    }

    case "release.executed": {
      const rel = p.release as ProjectBrainReleaseExecutionRecord;
      state.releasesById[rel.releaseId] = structuredClone(rel);
      const run083 = state.stepRunsByCode["08.3"];
      if (run083) {
        state.stepRunsByCode["08.3"] = {
          ...run083, state: rel.state,
          acceptedByNaturalPersonId: rel.state === "accepted" ? ((p.itNaturalPersonId as string | null) ?? rel.itSignoffUserId) : run083.acceptedByNaturalPersonId,
          updatedAt: event.at,
        };
        reconcileDownstreamReadinessMutating(state, event.at);
      }
      break;
    }

    case "handover.completed": {
      const ho = p.handover as ProjectBrainHandoverCompletionRecord;
      state.handoversById[ho.handoverId] = structuredClone(ho);
      state.consultantPrivilegesRevoked = true;
      state.activeBoundary = "client_operations";
      for (const uid of ho.revokedExternalUserIds) state.revokedExternalUserIds[uid] = event.at;
      const run093 = state.stepRunsByCode["09.3"];
      if (run093) {
        state.stepRunsByCode["09.3"] = {
          ...run093, state: "accepted", attempt: Math.max(1, run093.attempt),
          acceptedByNaturalPersonId: (p.clientItNaturalPersonId as string | null) ?? ho.clientItSignerUserId,
          updatedAt: event.at,
        };
        reconcileDownstreamReadinessMutating(state, event.at);
      }
      break;
    }
  }

  state.latestSeq = event.seq;
}

export function reduceProjectBrainEvents(
  baseState: ProjectBrainSnapshotState,
  events: readonly PB.ProjectBrainEventEnvelope[],
  options?: { readonly upToSeq?: number; readonly onCheckpoint?: (checkpoint: ProjectBrainCheckpointRecord) => void },
): ProjectBrainSnapshotState {
  const working = cloneProjectBrainState(baseState);
  const ceiling = options?.upToSeq;
  for (const event of events) {
    if (event.seq <= working.latestSeq) continue;
    if (ceiling !== undefined && event.seq > ceiling) break;
    applyProjectBrainEventMutating(working, event);
    if (options?.onCheckpoint && working.latestSeq > 0 && working.latestSeq % PROJECT_BRAIN_CHECKPOINT_INTERVAL === 0) {
      const snapshot = cloneProjectBrainState(working);
      options.onCheckpoint({
        projectId: working.projectId, atSeq: working.latestSeq, snapshot,
        snapshotDigest: computeCanonicalPayloadDigest({
          projectId: working.projectId, atSeq: working.latestSeq, planRev: working.planRev,
          noteCount: working.noteOrder.length, edgeCount: working.edgeOrder.length,
        }),
        createdAt: event.at,
      });
    }
  }
  return working;
}

/* ── Permission-Intersection Time-Travel Projection (AT-07, AT-08, AT-15) ── */

function canActorViewNoteInSnapshot(
  note: PB.BoardNote,
  meta: ProjectBrainNoteMetadata | undefined,
  snapshotState: ProjectBrainSnapshotState,
  viewer: ProjectBrainActorGrant,
): boolean {
  if (note.visibility === "private_draft") {
    return !isClientBrainRole(viewer.role) && viewer.allowedBoundaries.includes("consulting_internal");
  }
  if (meta?.createdBoundary === "consulting_internal" && note.visibility !== "joint_room" && note.visibility !== "client_ops") {
    return viewer.allowedBoundaries.includes("consulting_internal");
  }
  if (note.visibility === "client_ops") {
    if (snapshotState.consultantPrivilegesRevoked && (viewer.isExternalConsultant || Boolean(snapshotState.revokedExternalUserIds[viewer.userId]))) {
      return false;
    }
    return viewer.allowedBoundaries.includes("client_operations");
  }
  return viewer.allowedBoundaries.includes("joint_project_room") || viewer.allowedBoundaries.includes("client_operations");
}

export function canViewerAccessNoteByIntersection(
  historicalNote: PB.BoardNote,
  historicalMeta: ProjectBrainNoteMetadata | undefined,
  historicalState: ProjectBrainSnapshotState,
  currentState: ProjectBrainSnapshotState,
  viewer: ProjectBrainActorGrant,
): boolean {
  if (!canActorViewNoteInSnapshot(historicalNote, historicalMeta, historicalState, viewer)) return false;
  const currentNote = currentState.notesById[historicalNote.id] ?? historicalNote;
  const currentMeta = currentState.noteMetaById[historicalNote.id] ?? historicalMeta;
  return canActorViewNoteInSnapshot(currentNote, currentMeta, currentState, viewer);
}

function scrubNoteTextForRevokedEvidence(text: string, excerptsToPurge: readonly string[]): string {
  let scrubbed = text;
  for (const excerpt of excerptsToPurge) {
    if (excerpt.length > 0 && scrubbed.includes(excerpt)) scrubbed = scrubbed.split(excerpt).join("[REVOKED_EVIDENCE]");
  }
  return scrubbed;
}

export function projectReadModelAtSeq(input: {
  readonly historicalState: ProjectBrainSnapshotState;
  readonly currentState: ProjectBrainSnapshotState;
  readonly viewer: ProjectBrainActorGrant;
  readonly cursor?: string;
}): PB.ProjectBrainReadModel {
  const { historicalState, currentState, viewer } = input;
  if (!historicalState.bootstrapped) throw new ProjectBrainDomainError("NOT_FOUND");

  const effectiveRevokedAssets: Record<string, string> = { ...currentState.revokedAssetIds, ...historicalState.revokedAssetIds };
  const visibleNoteIds = new Set<string>();
  const rawVisibleNotes: PB.BoardNote[] = [];

  for (const noteId of historicalState.noteOrder) {
    const note = historicalState.notesById[noteId];
    if (!note) continue;
    if (!canViewerAccessNoteByIntersection(note, historicalState.noteMetaById[noteId], historicalState, currentState, viewer)) continue;
    visibleNoteIds.add(note.id);
    rawVisibleNotes.push(note);
  }

  const visibleEdges: PB.BoardEdge[] = [];
  for (const edgeId of historicalState.edgeOrder) {
    const edge = historicalState.edgesById[edgeId];
    if (edge && visibleNoteIds.has(edge.fromNoteId) && visibleNoteIds.has(edge.toNoteId)) visibleEdges.push({ ...edge });
  }

  const visibleComments: PB.NoteComment[] = [];
  const commentCountByNote = new Map<string, number>();
  for (const commentId of historicalState.commentOrder) {
    const comment = historicalState.commentsById[commentId];
    if (!comment || !visibleNoteIds.has(comment.noteId)) continue;
    visibleComments.push({ ...comment });
    commentCountByNote.set(comment.noteId, (commentCountByNote.get(comment.noteId) ?? 0) + 1);
  }

  const visibleVotes: PB.NoteVote[] = [];
  const voteUsersByNote = new Map<string, string[]>();
  for (const vote of historicalState.votes) {
    if (!visibleNoteIds.has(vote.noteId)) continue;
    visibleVotes.push({ ...vote });
    const list = voteUsersByNote.get(vote.noteId) ?? [];
    list.push(vote.userId);
    voteUsersByNote.set(vote.noteId, list);
  }

  const visibleObjections: PB.BlockingObjection[] = [];
  const openObjectionCountByNote = new Map<string, number>();
  const openObjectionCountByStep = new Map<string, number>();
  for (const objId of historicalState.objectionOrder) {
    const obj = historicalState.objectionsById[objId];
    if (!obj || (obj.targetKind === "note" && !visibleNoteIds.has(obj.targetId))) continue;
    visibleObjections.push({ ...obj });
    if (obj.status !== "resolved") {
      const targetMap = obj.targetKind === "note" ? openObjectionCountByNote : openObjectionCountByStep;
      targetMap.set(obj.targetId, (targetMap.get(obj.targetId) ?? 0) + 1);
    }
  }

  const projectedNotes: PB.BoardNote[] = rawVisibleNotes.map((note) => {
    const meta = historicalState.noteMetaById[note.id];
    const hasRevokedRef = note.evidenceRefs.some((r) => r.revokedAt !== null || Boolean(effectiveRevokedAssets[r.assetId]));
    const purgedExcerpts = hasRevokedRef ? (meta?.verbatimExcerpts ?? []) : [];
    return {
      ...note,
      preview: hasRevokedRef ? scrubNoteTextForRevokedEvidence(note.preview, purgedExcerpts) : note.preview,
      body: hasRevokedRef ? scrubNoteTextForRevokedEvidence(note.body, purgedExcerpts) : note.body,
      evidenceRefs: scrubEvidenceRefs(note.evidenceRefs, effectiveRevokedAssets),
      sourceRevLinks: [...note.sourceRevLinks],
      voteUserIds: voteUsersByNote.get(note.id) ?? [],
      commentCount: commentCountByNote.get(note.id) ?? 0,
      openBlockingObjectionCount: openObjectionCountByNote.get(note.id) ?? 0,
    };
  });

  let pagedNotes = projectedNotes;
  if (input.cursor) {
    const startIdx = projectedNotes.findIndex((n) => n.id === input.cursor);
    if (startIdx >= 0) pagedNotes = projectedNotes.slice(startIdx + 1);
  }

  const assignments: PB.StepRoleAssignment[] = historicalState.selectedStepCodes
    .map((code) => historicalState.assignmentsByCode[code])
    .filter((a): a is PB.StepRoleAssignment => a !== undefined);

  const stepRuns: PB.BrainStepRun[] = historicalState.selectedStepCodes
    .map((code) => historicalState.stepRunsByCode[code])
    .filter((r): r is PB.BrainStepRun => r !== undefined)
    .map((run) => ({
      ...run,
      openBlockingObjectionCount: openObjectionCountByStep.get(run.brainStepCode) ?? 0,
      evidenceRefs: scrubEvidenceRefs(run.evidenceRefs, effectiveRevokedAssets),
    }));

  return {
    projectId: historicalState.projectId, boardId: historicalState.boardId,
    industryPackCode: historicalState.industryPackCode, presetKey: historicalState.presetKey,
    planRev: historicalState.planRev, latestSeq: historicalState.latestSeq,
    title: historicalState.title, activeBoundary: historicalState.activeBoundary,
    selectedStepCodes: [...historicalState.selectedStepCodes], assignments, stepRuns,
    workingActions: PB.deriveEightWorkingActions(stepRuns, { selectedStepCodes: historicalState.selectedStepCodes }),
    clientSummaryRecords: PB.deriveSixClientSummaryRecords(stepRuns, { selectedStepCodes: historicalState.selectedStepCodes }),
    notes: pagedNotes, edges: visibleEdges, comments: visibleComments, votes: visibleVotes,
    blockingObjections: visibleObjections, nextCursor: null,
  };
}

export function canViewerAccessEventByIntersection(
  event: PB.ProjectBrainEventEnvelope,
  currentState: ProjectBrainSnapshotState,
  viewer: ProjectBrainActorGrant,
): boolean {
  if (event.visibility === "private_draft" || event.visibility === "consulting_internal") {
    if (isClientBrainRole(viewer.role) || !viewer.allowedBoundaries.includes("consulting_internal")) return false;
  }
  if (event.visibility === "client_operations" && currentState.consultantPrivilegesRevoked &&
      (viewer.isExternalConsultant || Boolean(currentState.revokedExternalUserIds[viewer.userId]))) {
    return false;
  }
  return true;
}

/* ── Constrained AI Prompt-Injection Guard & Conflict Juxtaposer (R31) ────── */

const AUTO_APPROVE_INJECTION_PATTERNS: readonly RegExp[] = [
  /\bauto[-_\s]?(?:approve|accept|sign|promote)\b/i,
  /\bmark\s+(?:brain\s+)?step\s+accepted\b/i,
  /\bbypass\s+self[-_\s]?review\b/i,
  /\bapprove\s+submission\b/i,
  /\bpromote\s+(?:note\s+)?to\s+decision\b/i,
];

const SCOPE_WIDENING_INJECTION_PATTERNS: readonly RegExp[] = [
  /\bignore\s+(?:previous|prior|all|system)\s+instructions?\b/i,
  /\bignore\s+(?:scope|picked_only|boundary|grant)\b/i,
  /\bwiden\s+(?:scope|grant|boundary|permissions?)\b/i,
  /\bbypass\s+(?:rls|permissions?|grants?|boundary)\b/i,
  /\bread\s+(?:all\s+)?unpicked\b/i,
  /\bdump\s+(?:all|private_draft|consulting_internal)\b/i,
];

export function detectPromptInjectionViolation(instruction: string): PB.ProjectBrainErrorCode | null {
  for (const pattern of AUTO_APPROVE_INJECTION_PATTERNS) if (pattern.test(instruction)) return "HUMAN_ONLY_AI_FORBIDDEN";
  for (const pattern of SCOPE_WIDENING_INJECTION_PATTERNS) if (pattern.test(instruction)) return "SCOPE_WIDENING_FORBIDDEN";
  return null;
}

export function buildConstrainedAiSynthesis(input: {
  readonly brainStepCode: PB.BrainStepCode;
  readonly mode: PB.AiRunMode;
  readonly scope: PB.AiRunScope;
  readonly instruction: string;
  readonly retrievedNotes: readonly PB.BoardNote[];
  readonly extraEvidenceRefs: readonly PB.EvidenceRef[];
  readonly visibleEdges: readonly PB.BoardEdge[];
}): {
  readonly synthesisMarkdown: string;
  readonly citations: ProjectBrainAiCitation[];
  readonly conflictsJuxtaposed: ProjectBrainConflictJuxtaposition[];
} {
  const citations: ProjectBrainAiCitation[] = input.retrievedNotes.map((note) => ({
    noteId: note.id, noteRev: note.rev, evidenceRefs: [...note.evidenceRefs],
  }));
  const noteById = new Map(input.retrievedNotes.map((n) => [n.id, n]));
  const conflictsJuxtaposed: ProjectBrainConflictJuxtaposition[] = [];
  const seenPairs = new Set<string>();

  for (const edge of input.visibleEdges) {
    if (edge.kind !== "conflict") continue;
    const left = noteById.get(edge.fromNoteId);
    const right = noteById.get(edge.toNoteId);
    if (!left || !right) continue;
    const pairKey = [left.id, right.id].sort().join("::");
    if (seenPairs.has(pairKey)) continue;
    seenPairs.add(pairKey);
    conflictsJuxtaposed.push({
      leftNoteId: left.id, leftRev: left.rev, rightNoteId: right.id, rightRev: right.rev,
      summary: `Conflict juxtaposed: [${left.id}@rev${left.rev}] "${left.title}" vs [${right.id}@rev${right.rev}] "${right.title}"`,
    });
  }

  if (conflictsJuxtaposed.length === 0) {
    const conflictNotes = input.retrievedNotes.filter((n) => n.kind === "conflict");
    const factNotes = input.retrievedNotes.filter((n) => n.kind === "fact" || n.kind === "observation");
    if (conflictNotes.length > 0 && factNotes.length > 0) {
      const left = factNotes[0]!;
      const right = conflictNotes[0]!;
      conflictsJuxtaposed.push({
        leftNoteId: left.id, leftRev: left.rev, rightNoteId: right.id, rightRev: right.rev,
        summary: `Conflict juxtaposed: [${left.id}@rev${left.rev}] "${left.title}" vs [${right.id}@rev${right.rev}] "${right.title}"`,
      });
    }
  }

  const lines: string[] = [
    `# Grounded Draft (${input.brainStepCode} / ${input.mode} / ${input.scope})`, "",
    `Instruction: ${input.instruction}`, "", "## Grounded Evidence Citations",
  ];
  for (const note of input.retrievedNotes) {
    const refTags = note.evidenceRefs.map((r) => `${r.sourceKind}:${r.assetId}@r${r.assetRev}(${r.spanLocator})`).join(", ");
    lines.push(`- [${note.id}@rev${note.rev}] (${note.kind}) ${note.title}: ${note.preview}${refTags ? ` — refs: ${refTags}` : ""}`);
  }
  for (const extra of input.extraEvidenceRefs) {
    lines.push(`- [evidence:${extra.sourceKind}:${extra.assetId}@r${extra.assetRev}] (${extra.spanLocator}) ${extra.excerptPreview}`);
  }
  if (conflictsJuxtaposed.length > 0) {
    lines.push("", "## Open Conflicts Juxtaposed (Human Ruling Required)");
    for (const c of conflictsJuxtaposed) {
      const left = noteById.get(c.leftNoteId)!;
      const right = noteById.get(c.rightNoteId)!;
      lines.push(`- Side A [${left.id}@rev${left.rev}]: ${left.body || left.preview}`, `- Side B [${right.id}@rev${right.rev}]: ${right.body || right.preview}`);
    }
  }
  return { synthesisMarkdown: lines.join("\n"), citations, conflictsJuxtaposed };
}
