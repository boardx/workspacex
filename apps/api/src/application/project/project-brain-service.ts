/**
 * Project Brain v1.0 application service and repository/AI ports.
 *
 * Implements all 11 operations from @repo/contracts projectBrain.operations plus
 * multi-source evidence revocation cascade, staged dual-signoff release/rollback,
 * blind takeover scorecard verification, and zero-leakage blank template export.
 *
 * Onion architecture (application layer): imports domain/*, application/*, and @repo/contracts.
 */
import { randomUUID } from "node:crypto";
import type { z } from "zod";
import { projectBrain as PB } from "@repo/contracts";
import { S00_STEP_CONTRACT_BY_CODE } from "@repo/contracts/project-brain-s00";
import type { OrgId } from "../../domain/org-id";
import {
  PROJECT_BRAIN_CHECKPOINT_INTERVAL, ProjectBrainDomainError, areDirectUpstreamsAccepted,
  buildConstrainedAiSynthesis, buildNetHoursValueCheckpoint, canViewerAccessEventByIntersection,
  canViewerAccessNoteByIntersection, computeArtifactContentDigest, computeCanonicalPayloadDigest,
  computeHandoverPacketDigest, computeReleasePacketDigest, defaultAllowedBoundariesForRole,
  detectPromptInjectionViolation, isClientBrainRole, isExternalConsultantBrainRole,
  projectReadModelAtSeq, reduceProjectBrainEvents, synthesizeDefaultStepAssignments,
  type ProjectBrainActorGrant, type ProjectBrainAiCitation, type ProjectBrainAiRunRecord,
  type ProjectBrainArtifactRevisionRecord, type ProjectBrainBlindDrillScorecard,
  type ProjectBrainCheckpointRecord, type ProjectBrainConflictJuxtaposition,
  type ProjectBrainHandoverCompletionRecord, type ProjectBrainReleaseExecutionRecord,
  type ProjectBrainSnapshotState, type ProjectBrainStagedHandoverPacket,
  type ProjectBrainStagedReleasePacket, type ProjectBrainSubmissionRecord,
  type ProjectBrainTerminalRollbackReceipt, type ProjectBrainValueObservationLedger,
} from "../../domain/project/project-brain-reducer";

export {
  PROJECT_BRAIN_CHECKPOINT_INTERVAL, ProjectBrainDomainError, buildNetHoursValueCheckpoint,
  computeArtifactContentDigest, computeCanonicalPayloadDigest, computeHandoverPacketDigest,
  computeReleasePacketDigest,
};

export const PROJECT_BRAIN_REPOSITORY = Symbol("PROJECT_BRAIN_REPOSITORY");
export const PROJECT_BRAIN_SERVICE = Symbol("PROJECT_BRAIN_SERVICE");
export const PROJECT_BRAIN_AI_MODEL_PORT = Symbol("PROJECT_BRAIN_AI_MODEL_PORT");

/* ── Contract-Derived Input & Output Types ────────────────────────────────── */

export type BootstrapEngagementInput = z.input<typeof PB.operations.bootstrapEngagement.in>;
export type BootstrapEngagementOutput = z.infer<typeof PB.operations.bootstrapEngagement.out>;
export type PublishPlanRevisionParams = z.input<typeof PB.operations.publishPlanRevision.params>;
export type PublishPlanRevisionInput = z.input<typeof PB.operations.publishPlanRevision.in>;
export type PublishPlanRevisionOutput = z.infer<typeof PB.operations.publishPlanRevision.out>;
export type GetBrainInput = z.input<typeof PB.operations.getBrain.in>;
export type GetBrainOutput = z.infer<typeof PB.operations.getBrain.out>;
export type ListEventsInput = z.input<typeof PB.operations.listEvents.in>;
export type ListEventsOutput = z.infer<typeof PB.operations.listEvents.out>;
export type ExecuteBoardCommandsParams = z.input<typeof PB.operations.executeBoardCommands.params>;
export type ExecuteBoardCommandsInput = z.input<typeof PB.operations.executeBoardCommands.in>;
export type ExecuteBoardCommandsOutput = z.infer<typeof PB.operations.executeBoardCommands.out>;
export type CreateAiRunInput = z.input<typeof PB.operations.createAiRun.in>;
export type CreateAiRunOutput = z.infer<typeof PB.operations.createAiRun.out>;
export type CreateArtifactInput = z.input<typeof PB.operations.createArtifact.in>;
export type CreateArtifactOutput = z.infer<typeof PB.operations.createArtifact.out>;
export type SubmitBrainStepParams = z.input<typeof PB.operations.submitBrainStep.params>;
export type SubmitBrainStepInput = z.input<typeof PB.operations.submitBrainStep.in>;
export type SubmitBrainStepOutput = z.infer<typeof PB.operations.submitBrainStep.out>;
export type DecideSubmissionParams = z.input<typeof PB.operations.decideSubmission.params>;
export type DecideSubmissionInput = z.input<typeof PB.operations.decideSubmission.in>;
export type DecideSubmissionOutput = z.infer<typeof PB.operations.decideSubmission.out>;
export type ExecuteReleaseParams = z.input<typeof PB.operations.executeRelease.params>;
export type ExecuteReleaseInput = z.input<typeof PB.operations.executeRelease.in>;
export type ExecuteReleaseOutput = z.infer<typeof PB.operations.executeRelease.out>;
export type CompleteHandoverParams = z.input<typeof PB.operations.completeHandover.params>;
export type CompleteHandoverInput = z.input<typeof PB.operations.completeHandover.in>;
export type CompleteHandoverOutput = z.infer<typeof PB.operations.completeHandover.out>;

/* ── Repository & AI Model Ports ──────────────────────────────────────────── */

export interface ProjectBrainEngagementRow {
  readonly projectId: string;
  readonly boardId: string;
  readonly industryPackCode: string;
  readonly presetKey: PB.MethodPlanPresetKey | null;
  readonly planRev: number;
  readonly headSeq: number;
  readonly activeBoundary: PB.CollaborationBoundary;
  readonly consultantPrivilegesRevoked: boolean;
}

export interface ProjectBrainIdempotencyReceipt {
  readonly operationName: string;
  readonly idempotencyKey: string;
  readonly actorId: string;
  readonly payloadDigest: string;
  readonly appliedSeq: number;
  readonly responseBody: unknown;
}

export interface ProjectBrainGestureReceipt {
  readonly boardId: string;
  readonly clientId: string;
  readonly gestureId: string;
  readonly payloadDigest: string;
  readonly appliedSeq: number;
  readonly events: PB.ProjectBrainEventEnvelope[];
}

export interface ProjectBrainRepositoryTx {
  findIdempotencyReceipt(operationName: string, idempotencyKey: string): Promise<ProjectBrainIdempotencyReceipt | null>;
  saveIdempotencyReceipt(receipt: ProjectBrainIdempotencyReceipt): Promise<void>;
  findGestureReceipt(boardId: string, clientId: string, gestureId: string): Promise<ProjectBrainGestureReceipt | null>;
  saveGestureReceipt(receipt: ProjectBrainGestureReceipt): Promise<void>;
  loadStateAtSeq(asOfSeq?: number): Promise<ProjectBrainSnapshotState>;
  loadEventsAfter(afterSeq: number, limit: number): Promise<{ readonly events: PB.ProjectBrainEventEnvelope[]; readonly latestSeq: number; readonly hasMore: boolean }>;
  appendEventsAndPersist(input: {
    readonly engagement: ProjectBrainEngagementRow;
    readonly events: readonly PB.ProjectBrainEventEnvelope[];
    readonly checkpoints: readonly ProjectBrainCheckpointRecord[];
  }): Promise<void>;
}

export interface ProjectBrainRepositoryPort {
  withLockedProjectBrain<T>(
    scope: { readonly orgId: OrgId; readonly projectId: string; readonly userId: string },
    mode: "read" | "write",
    fn: (tx: ProjectBrainRepositoryTx) => Promise<T>,
  ): Promise<T>;
}

export interface ProjectBrainAiModelInvocation {
  readonly orgId: OrgId;
  readonly projectId: string;
  readonly brainStepCode: PB.BrainStepCode;
  readonly mode: PB.AiRunMode;
  readonly scope: PB.AiRunScope;
  readonly instruction: string;
  readonly retrievedNotes: readonly PB.BoardNote[];
  readonly extraEvidenceRefs: readonly PB.EvidenceRef[];
  readonly visibleEdges: readonly PB.BoardEdge[];
}

export interface ProjectBrainAiModelPort {
  synthesize(input: ProjectBrainAiModelInvocation): Promise<{
    readonly synthesisMarkdown: string;
    readonly citations: ProjectBrainAiCitation[];
    readonly conflictsJuxtaposed: ProjectBrainConflictJuxtaposition[];
  }>;
}

export interface ProjectBrainRequestScope {
  readonly orgId: OrgId;
  readonly projectId: string;
  readonly userId: string;
  readonly headerIdempotencyKey?: string;
  readonly clientId?: string;
  readonly gestureId?: string;
  readonly requestedRole?: PB.ProjectBrainRole;
  readonly nowIso?: string;
}

/* ── Blind Drill Scorecard Helpers (AT-19) ────────────────────────────────── */

export function formatBlindDrillMarkdown(title: string, scorecard: ProjectBrainBlindDrillScorecard): string {
  return [
    `# ${title}`, "", "```json", JSON.stringify({ blindDrillScorecard: scorecard }), "```", "",
    `- Primary unassisted drills: ${scorecard.primaryPassed}/${scorecard.primaryTotal}`,
    `- Backup unassisted drills: ${scorecard.backupPassed}/${scorecard.backupTotal}`,
    `- Consultant hints used: ${scorecard.consultantHintsUsed}`,
    `- AI calls used: ${scorecard.aiCallsUsed}`,
  ].join("\n");
}

export function extractBlindDrillScorecard(contentMarkdown: string): ProjectBrainBlindDrillScorecard | null {
  const jsonBlockMatch = /```json\s*([\s\S]*?)```/i.exec(contentMarkdown);
  if (jsonBlockMatch?.[1]) {
    try {
      const parsed = JSON.parse(jsonBlockMatch[1]) as { blindDrillScorecard?: Partial<ProjectBrainBlindDrillScorecard> } & Partial<ProjectBrainBlindDrillScorecard>;
      const c = parsed.blindDrillScorecard ?? parsed;
      if (typeof c.primaryPassed === "number" && typeof c.backupPassed === "number") {
        return {
          primaryPassed: c.primaryPassed, primaryTotal: c.primaryTotal ?? 3,
          backupPassed: c.backupPassed, backupTotal: c.backupTotal ?? 3,
          consultantHintsUsed: c.consultantHintsUsed ?? 0, aiCallsUsed: c.aiCallsUsed ?? 0,
        };
      }
    } catch { /* fall through to line parser */ }
  }
  const primaryMatch = /primary[^0-9]*([0-9]+)\s*\/\s*([0-9]+)/i.exec(contentMarkdown);
  const backupMatch = /backup[^0-9]*([0-9]+)\s*\/\s*([0-9]+)/i.exec(contentMarkdown);
  if (!primaryMatch || !backupMatch) return null;
  const hintsMatch = /hints?[^0-9]*([0-9]+)/i.exec(contentMarkdown);
  const aiMatch = /ai(?:\s+calls?)?[^0-9]*([0-9]+)/i.exec(contentMarkdown);
  return {
    primaryPassed: Number(primaryMatch[1]), primaryTotal: Number(primaryMatch[2]),
    backupPassed: Number(backupMatch[1]), backupTotal: Number(backupMatch[2]),
    consultantHintsUsed: hintsMatch ? Number(hintsMatch[1]) : 0, aiCallsUsed: aiMatch ? Number(aiMatch[1]) : 0,
  };
}

function isBlindDrillComplete(scorecard: ProjectBrainBlindDrillScorecard | null): boolean {
  if (!scorecard) return false;
  return (
    scorecard.primaryTotal >= 3 && scorecard.primaryPassed === scorecard.primaryTotal &&
    scorecard.backupTotal >= 3 && scorecard.backupPassed === scorecard.backupTotal &&
    scorecard.consultantHintsUsed === 0 && scorecard.aiCallsUsed === 0
  );
}

const DEFAULT_VALUE_LEDGER: ProjectBrainValueObservationLedger = {
  baselineStepCode: "02.3",
  checkpoints: [
    buildNetHoursValueCheckpoint({ milestone: "D+7", grossHoursSaved: 42, humanReviewHours: 8, exceptionReworkHours: 3, inferenceCostEquivalentHours: 1.5 }),
    buildNetHoursValueCheckpoint({ milestone: "D+30", grossHoursSaved: 180, humanReviewHours: 28, exceptionReworkHours: 9, inferenceCostEquivalentHours: 6 }),
    buildNetHoursValueCheckpoint({ milestone: "D+90", grossHoursSaved: 560, humanReviewHours: 76, exceptionReworkHours: 18, inferenceCostEquivalentHours: 17 }),
  ],
};

const defaultAiModelPort: ProjectBrainAiModelPort = {
  async synthesize(input) { return buildConstrainedAiSynthesis(input); },
};

const newEventId = () => `evt_${randomUUID().replace(/-/g, "")}`;

/* ── Application Service ──────────────────────────────────────────────────── */

export class ProjectBrainService {
  private readonly memberDirectory = new Map<string, ProjectBrainActorGrant>();
  private readonly stagedReleases = new Map<string, ProjectBrainStagedReleasePacket>();
  private readonly stagedHandovers = new Map<string, ProjectBrainStagedHandoverPacket>();

  constructor(
    private readonly repo: ProjectBrainRepositoryPort,
    private readonly aiModel: ProjectBrainAiModelPort = defaultAiModelPort,
  ) {}

  registerMemberGrant(projectId: string, grant: {
    readonly userId: string;
    readonly naturalPersonId: string;
    readonly displayName?: string;
    readonly role: PB.ProjectBrainRole;
    readonly allowedBoundaries?: readonly PB.CollaborationBoundary[];
    readonly allowedPurposes?: readonly PB.GrantPurpose[];
    readonly hasReleaseExecutionGrant?: boolean;
  }): ProjectBrainActorGrant {
    const record: ProjectBrainActorGrant = {
      userId: grant.userId,
      naturalPersonId: grant.naturalPersonId,
      displayName: grant.displayName ?? grant.userId,
      role: grant.role,
      allowedBoundaries: grant.allowedBoundaries ?? defaultAllowedBoundariesForRole(grant.role),
      allowedPurposes: grant.allowedPurposes ?? (isClientBrainRole(grant.role) ? ["joint_delivery", "client_operation"] : ["member_execution", "joint_delivery"]),
      hasReleaseExecutionGrant: grant.hasReleaseExecutionGrant ?? (grant.role === "fde" || grant.role === "client_it_data_owner"),
      isExternalConsultant: isExternalConsultantBrainRole(grant.role),
    };
    this.memberDirectory.set(`${projectId}::${grant.userId}`, record);
    return record;
  }

  stageReleasePacket(projectId: string, packet: ProjectBrainStagedReleasePacket): void {
    this.stagedReleases.set(`${projectId}::${packet.releaseId}`, structuredClone(packet));
  }

  stageHandoverPacket(projectId: string, packet: ProjectBrainStagedHandoverPacket): void {
    this.stagedHandovers.set(`${projectId}::${packet.handoverId}`, structuredClone(packet));
  }

  private makeGrantFromRole(userId: string, naturalPersonId: string, role: PB.ProjectBrainRole, execOverride = false): ProjectBrainActorGrant {
    return {
      userId, naturalPersonId, displayName: userId, role,
      allowedBoundaries: defaultAllowedBoundariesForRole(role),
      allowedPurposes: isClientBrainRole(role) ? ["joint_delivery", "client_operation"] : ["member_execution", "joint_delivery"],
      hasReleaseExecutionGrant: execOverride || role === "fde" || role === "client_it_data_owner",
      isExternalConsultant: isExternalConsultantBrainRole(role),
    };
  }

  private resolveActorGrant(projectId: string, userId: string, state: ProjectBrainSnapshotState, requestedRole?: PB.ProjectBrainRole): ProjectBrainActorGrant {
    const registered = this.memberDirectory.get(`${projectId}::${userId}`);
    if (registered) return registered;
    for (const a of Object.values(state.assignmentsByCode)) {
      if (a.ownerUserId === userId) return this.makeGrantFromRole(userId, a.ownerNaturalPersonId, a.ownerRole, a.brainStepCode === "08.3");
      if (a.reviewerUserId === userId) return this.makeGrantFromRole(userId, a.reviewerNaturalPersonId, a.reviewerRole);
    }
    return this.makeGrantFromRole(userId, `person:${userId}`, requestedRole ?? "partner_consultant");
  }

  private assertNotRevokedConsultant(state: ProjectBrainSnapshotState, actor: ProjectBrainActorGrant): void {
    if (state.consultantPrivilegesRevoked && (actor.isExternalConsultant || Boolean(state.revokedExternalUserIds[actor.userId]))) {
      throw new ProjectBrainDomainError("SCOPE_WIDENING_FORBIDDEN");
    }
  }

  private assertRefsNotRevoked(refs: readonly PB.EvidenceRef[], state: ProjectBrainSnapshotState): void {
    for (const ref of refs) {
      if (ref.revokedAt !== null || Boolean(state.revokedAssetIds[ref.assetId])) {
        throw new ProjectBrainDomainError("MISSING_EVIDENCE");
      }
    }
  }

  private resolveIdempotencyKey(scope: ProjectBrainRequestScope, bodyKey: string): string {
    if (scope.headerIdempotencyKey && scope.headerIdempotencyKey.trim().length > 0 && scope.headerIdempotencyKey.trim() !== bodyKey.trim()) {
      throw new ProjectBrainDomainError("KEY_REUSED");
    }
    return bodyKey.trim();
  }

  private buildEngagementRow(state: ProjectBrainSnapshotState): ProjectBrainEngagementRow {
    return {
      projectId: state.projectId, boardId: state.boardId, industryPackCode: state.industryPackCode,
      presetKey: state.presetKey, planRev: state.planRev, headSeq: state.latestSeq,
      activeBoundary: state.activeBoundary, consultantPrivilegesRevoked: state.consultantPrivilegesRevoked,
    };
  }

  private async commitEvents(
    tx: ProjectBrainRepositoryTx,
    baseState: ProjectBrainSnapshotState,
    events: readonly PB.ProjectBrainEventEnvelope[],
  ): Promise<ProjectBrainSnapshotState> {
    const checkpoints: ProjectBrainCheckpointRecord[] = [];
    const nextState = reduceProjectBrainEvents(baseState, events, { onCheckpoint: (cp) => checkpoints.push(cp) });
    await tx.appendEventsAndPersist({ engagement: this.buildEngagementRow(nextState), events, checkpoints });
    return nextState;
  }

  /* ── 1. bootstrapEngagement ─────────────────────────────────────────────── */

  async bootstrapEngagement(scope: ProjectBrainRequestScope, rawInput: BootstrapEngagementInput): Promise<BootstrapEngagementOutput> {
    const input = PB.operations.bootstrapEngagement.in.parse(rawInput);
    const idempotencyKey = this.resolveIdempotencyKey(scope, input.idempotencyKey);
    const payloadDigest = computeCanonicalPayloadDigest({
      projectId: scope.projectId, industryPackCode: input.industryPackCode, presetKey: input.presetKey,
      title: input.title, defaultBoundary: input.defaultBoundary, initialAssignments: input.initialAssignments ?? null,
    });

    return this.repo.withLockedProjectBrain(scope, "write", async (tx) => {
      const receipt = await tx.findIdempotencyReceipt("bootstrapEngagement", idempotencyKey);
      if (receipt) {
        if (receipt.payloadDigest !== payloadDigest) throw new ProjectBrainDomainError("KEY_REUSED");
        return PB.operations.bootstrapEngagement.out.parse(receipt.responseBody);
      }
      const currentState = await tx.loadStateAtSeq();
      if (currentState.bootstrapped) throw new ProjectBrainDomainError("KEY_REUSED");
      if (scope.requestedRole === "ai_assistant") throw new ProjectBrainDomainError("HUMAN_ONLY_AI_FORBIDDEN");

      const selectedStepCodes = [...PB.METHOD_PLAN_PRESETS[input.presetKey].brainStepCodes];
      const assignments = input.initialAssignments && input.initialAssignments.length > 0
        ? input.initialAssignments
        : synthesizeDefaultStepAssignments(selectedStepCodes);
      const dagCheck = PB.validateMethodPlanDag(selectedStepCodes, assignments);
      if (!dagCheck.valid) throw new ProjectBrainDomainError(dagCheck.primaryErrorCode ?? "INVALID_DAG_DEPENDENCY");

      const now = scope.nowIso ?? new Date().toISOString();
      const boardId = `brd_${scope.projectId}`;
      const event: PB.ProjectBrainEventEnvelope = {
        id: newEventId(), projectId: scope.projectId, boardId, seq: currentState.latestSeq + 1,
        kind: "engagement.bootstrapped", actorId: scope.userId, at: now, entityId: scope.projectId, rev: 1,
        payload: { boardId, industryPackCode: input.industryPackCode, presetKey: input.presetKey, planRev: 1, title: input.title, defaultBoundary: input.defaultBoundary, selectedStepCodes, assignments },
        causationId: idempotencyKey, visibility: input.defaultBoundary, requiredGrantPurpose: "joint_delivery",
      };

      const nextState = await this.commitEvents(tx, currentState, [event]);
      const response = PB.operations.bootstrapEngagement.out.parse({
        projectId: scope.projectId, boardId: nextState.boardId, planRev: nextState.planRev,
        presetKey: input.presetKey, selectedStepCodes: nextState.selectedStepCodes,
        latestSeq: nextState.latestSeq, bootstrappedAt: now,
      });
      await tx.saveIdempotencyReceipt({ operationName: "bootstrapEngagement", idempotencyKey, actorId: scope.userId, payloadDigest, appliedSeq: nextState.latestSeq, responseBody: response });
      return response;
    });
  }

  /* ── 2. publishPlanRevision ─────────────────────────────────────────────── */

  async publishPlanRevision(scope: ProjectBrainRequestScope, rawParams: PublishPlanRevisionParams, rawInput: PublishPlanRevisionInput): Promise<PublishPlanRevisionOutput> {
    const params = PB.operations.publishPlanRevision.params.parse(rawParams);
    const input = PB.operations.publishPlanRevision.in.parse(rawInput);
    const idempotencyKey = this.resolveIdempotencyKey(scope, input.idempotencyKey);
    const payloadDigest = computeCanonicalPayloadDigest({
      projectId: params.projectId, planRev: params.planRev, expectedPrevPlanRev: input.expectedPrevPlanRev,
      presetKey: input.presetKey, selectedStepCodes: input.selectedStepCodes, assignments: input.assignments, changeReason: input.changeReason,
    });

    return this.repo.withLockedProjectBrain(scope, "write", async (tx) => {
      const receipt = await tx.findIdempotencyReceipt("publishPlanRevision", idempotencyKey);
      if (receipt) {
        if (receipt.payloadDigest !== payloadDigest) throw new ProjectBrainDomainError("KEY_REUSED");
        return PB.operations.publishPlanRevision.out.parse(receipt.responseBody);
      }
      const currentState = await tx.loadStateAtSeq();
      if (!currentState.bootstrapped) throw new ProjectBrainDomainError("NOT_FOUND");
      const actor = this.resolveActorGrant(scope.projectId, scope.userId, currentState, scope.requestedRole);
      if (actor.role === "ai_assistant") throw new ProjectBrainDomainError("HUMAN_ONLY_AI_FORBIDDEN");
      this.assertNotRevokedConsultant(currentState, actor);
      if (input.expectedPrevPlanRev !== currentState.planRev || params.planRev !== currentState.planRev + 1) {
        throw new ProjectBrainDomainError("REV_CHANGED");
      }
      const dagCheck = PB.validateMethodPlanDag(input.selectedStepCodes, input.assignments);
      if (!dagCheck.valid) throw new ProjectBrainDomainError(dagCheck.primaryErrorCode ?? "INVALID_DAG_DEPENDENCY");

      const now = scope.nowIso ?? new Date().toISOString();
      const event: PB.ProjectBrainEventEnvelope = {
        id: newEventId(), projectId: scope.projectId, boardId: currentState.boardId, seq: currentState.latestSeq + 1,
        kind: "plan.published", actorId: scope.userId, at: now, entityId: `plan_${params.planRev}`, rev: params.planRev,
        payload: { planRev: params.planRev, presetKey: input.presetKey, selectedStepCodes: input.selectedStepCodes, assignments: input.assignments, changeReason: input.changeReason },
        causationId: idempotencyKey, visibility: currentState.activeBoundary, requiredGrantPurpose: "joint_delivery",
      };

      const nextState = await this.commitEvents(tx, currentState, [event]);
      const response = PB.operations.publishPlanRevision.out.parse({
        projectId: scope.projectId, planRev: nextState.planRev, selectedStepCodes: nextState.selectedStepCodes,
        latestSeq: nextState.latestSeq, publishedBy: scope.userId, publishedAt: now,
      });
      await tx.saveIdempotencyReceipt({ operationName: "publishPlanRevision", idempotencyKey, actorId: scope.userId, payloadDigest, appliedSeq: nextState.latestSeq, responseBody: response });
      return response;
    });
  }

  /* ── 3. getBrain & 4. listEvents ────────────────────────────────────────── */

  async getBrain(scope: ProjectBrainRequestScope, rawInput: GetBrainInput): Promise<GetBrainOutput> {
    const input = PB.operations.getBrain.in.parse(rawInput);
    return this.repo.withLockedProjectBrain(scope, "read", async (tx) => {
      const currentState = await tx.loadStateAtSeq();
      if (!currentState.bootstrapped) throw new ProjectBrainDomainError("NOT_FOUND");
      const viewer = this.resolveActorGrant(scope.projectId, scope.userId, currentState, scope.requestedRole);
      if (currentState.consultantPrivilegesRevoked && currentState.activeBoundary === "client_operations" &&
          (viewer.isExternalConsultant || Boolean(currentState.revokedExternalUserIds[viewer.userId]))) {
        throw new ProjectBrainDomainError("SCOPE_WIDENING_FORBIDDEN");
      }
      const asOfSeq = input.atSeq !== undefined ? Math.min(input.atSeq, currentState.latestSeq) : currentState.latestSeq;
      if (asOfSeq <= 0) throw new ProjectBrainDomainError("NOT_FOUND");
      const historicalState = asOfSeq === currentState.latestSeq ? currentState : await tx.loadStateAtSeq(asOfSeq);
      return PB.operations.getBrain.out.parse(projectReadModelAtSeq({ historicalState, currentState, viewer, cursor: input.cursor }));
    });
  }

  async listEvents(scope: ProjectBrainRequestScope, rawInput: ListEventsInput): Promise<ListEventsOutput> {
    const input = PB.operations.listEvents.in.parse(rawInput);
    return this.repo.withLockedProjectBrain(scope, "read", async (tx) => {
      const currentState = await tx.loadStateAtSeq();
      if (!currentState.bootstrapped) throw new ProjectBrainDomainError("NOT_FOUND");
      const viewer = this.resolveActorGrant(scope.projectId, scope.userId, currentState, scope.requestedRole);
      this.assertNotRevokedConsultant(currentState, viewer);
      const afterSeq = input.afterSeq ?? 0;
      const limit = input.limit ?? 100;
      const loaded = await tx.loadEventsAfter(afterSeq, Math.min(500, limit * 2));
      const visible = loaded.events.filter((evt) => canViewerAccessEventByIntersection(evt, currentState, viewer));
      return PB.operations.listEvents.out.parse({
        items: visible.slice(0, limit), latestSeq: currentState.latestSeq, hasMore: visible.length > limit || loaded.hasMore,
      });
    });
  }

  /* ── 5. executeBoardCommands ────────────────────────────────────────────── */

  async executeBoardCommands(scope: ProjectBrainRequestScope, rawParams: ExecuteBoardCommandsParams, rawInput: ExecuteBoardCommandsInput): Promise<ExecuteBoardCommandsOutput> {
    const params = PB.operations.executeBoardCommands.params.parse(rawParams);
    const input = PB.operations.executeBoardCommands.in.parse(rawInput);
    const idempotencyKey = this.resolveIdempotencyKey(scope, input.idempotencyKey);
    const payloadDigest = computeCanonicalPayloadDigest({ projectId: params.projectId, boardId: params.boardId, commands: input.commands });
    const colonIdx = idempotencyKey.indexOf(":");
    const clientId = scope.clientId ?? (colonIdx > 0 ? idempotencyKey.slice(0, colonIdx) : undefined);
    const gestureId = scope.gestureId ?? (colonIdx > 0 ? idempotencyKey.slice(colonIdx + 1) : undefined);

    return this.repo.withLockedProjectBrain(scope, "write", async (tx) => {
      const receipt = await tx.findIdempotencyReceipt("executeBoardCommands", idempotencyKey);
      if (receipt) {
        if (receipt.payloadDigest !== payloadDigest) throw new ProjectBrainDomainError("KEY_REUSED");
        return PB.operations.executeBoardCommands.out.parse(receipt.responseBody);
      }
      if (clientId && gestureId) {
        const gesture = await tx.findGestureReceipt(params.boardId, clientId, gestureId);
        if (gesture) {
          if (gesture.payloadDigest !== payloadDigest) throw new ProjectBrainDomainError("KEY_REUSED");
          return PB.operations.executeBoardCommands.out.parse({ boardId: params.boardId, appliedSeq: gesture.appliedSeq, events: gesture.events });
        }
      }

      const currentState = await tx.loadStateAtSeq();
      if (!currentState.bootstrapped || currentState.boardId !== params.boardId) throw new ProjectBrainDomainError("NOT_FOUND");
      const actor = this.resolveActorGrant(scope.projectId, scope.userId, currentState, scope.requestedRole);
      this.assertNotRevokedConsultant(currentState, actor);
      if (input.baseSeq > currentState.latestSeq) throw new ProjectBrainDomainError("REV_CHANGED");

      const now = scope.nowIso ?? new Date().toISOString();
      let working = currentState;
      const emittedEvents: PB.ProjectBrainEventEnvelope[] = [];
      for (const cmd of input.commands) {
        const evt = this.buildBoardCommandEvent(working, actor, params.boardId, cmd, working.latestSeq + 1, now, idempotencyKey);
        emittedEvents.push(evt);
        working = reduceProjectBrainEvents(working, [evt]);
      }

      const persistedState = await this.commitEvents(tx, currentState, emittedEvents);
      const response = PB.operations.executeBoardCommands.out.parse({ boardId: params.boardId, appliedSeq: persistedState.latestSeq, events: emittedEvents });
      await tx.saveIdempotencyReceipt({ operationName: "executeBoardCommands", idempotencyKey, actorId: scope.userId, payloadDigest, appliedSeq: persistedState.latestSeq, responseBody: response });
      if (clientId && gestureId) {
        await tx.saveGestureReceipt({ boardId: params.boardId, clientId, gestureId, payloadDigest, appliedSeq: persistedState.latestSeq, events: emittedEvents });
      }
      return response;
    });
  }

  private buildBoardCommandEvent(
    state: ProjectBrainSnapshotState,
    actor: ProjectBrainActorGrant,
    boardId: string,
    cmd: PB.BoardCommand,
    seq: number,
    now: string,
    causationId: string,
  ): PB.ProjectBrainEventEnvelope {
    const id = newEventId();
    const toEventVis = (v: PB.BoardNoteVisibility): PB.EventVisibility =>
      v === "private_draft" ? "private_draft" : v === "client_ops" ? "client_operations" : "joint_project_room";

    switch (cmd.op) {
      case "create_note": {
        if (state.notesById[cmd.noteId]) throw new ProjectBrainDomainError("REV_CHANGED");
        if (cmd.kind === "decision" && actor.role === "ai_assistant") throw new ProjectBrainDomainError("HUMAN_ONLY_AI_FORBIDDEN");
        if (cmd.visibility === "private_draft" && isClientBrainRole(actor.role)) throw new ProjectBrainDomainError("SCOPE_WIDENING_FORBIDDEN");
        this.assertRefsNotRevoked(cmd.evidenceRefs, state);
        for (const link of cmd.sourceRevLinks) {
          const src = state.notesById[link.sourceNoteId];
          if (!src || src.archivedAt !== null) throw new ProjectBrainDomainError("NOT_FOUND");
          if (!canViewerAccessNoteByIntersection(src, state.noteMetaById[src.id], state, state, actor)) throw new ProjectBrainDomainError("SCOPE_WIDENING_FORBIDDEN");
          if (link.sourceRev > src.rev) throw new ProjectBrainDomainError("REV_CHANGED");
        }
        const note: PB.BoardNote = {
          id: cmd.noteId, boardId, projectId: state.projectId, kind: cmd.kind, title: cmd.title,
          preview: cmd.preview, body: cmd.body, x: cmd.x, y: cmd.y, width: cmd.width, height: cmd.height,
          rotationDeg: cmd.rotationDeg, sheetIndex: cmd.sheetIndex, authorId: actor.userId,
          authorDisplayName: actor.displayName, visibility: cmd.visibility, rev: 1, archivedAt: null,
          evidenceRefs: [...cmd.evidenceRefs], sourceRevLinks: [...cmd.sourceRevLinks],
          voteUserIds: [], commentCount: 0, openBlockingObjectionCount: 0, createdAt: now, updatedAt: now,
        };
        return {
          id, projectId: state.projectId, boardId, seq, kind: "board.note_created", actorId: actor.userId,
          at: now, entityId: note.id, rev: 1,
          payload: { note, authorRole: actor.role, createdBoundary: cmd.visibility === "private_draft" ? "consulting_internal" : state.activeBoundary },
          causationId, visibility: toEventVis(cmd.visibility),
          requiredGrantPurpose: cmd.visibility === "private_draft" ? "member_execution" : "joint_delivery",
        };
      }

      case "update_note": {
        const existing = state.notesById[cmd.noteId];
        if (!existing || existing.archivedAt !== null || !canViewerAccessNoteByIntersection(existing, state.noteMetaById[existing.id], state, state, actor)) {
          throw new ProjectBrainDomainError("NOT_FOUND");
        }
        if (existing.rev !== cmd.expectedRev) throw new ProjectBrainDomainError("REV_CHANGED");
        if (cmd.kind === "decision") {
          if (actor.role === "ai_assistant") throw new ProjectBrainDomainError("HUMAN_ONLY_AI_FORBIDDEN");
          if (existing.openBlockingObjectionCount > 0) throw new ProjectBrainDomainError("BLOCKING_OBJECTION_OPEN");
        }
        if (cmd.visibility !== undefined && cmd.visibility !== existing.visibility) {
          if (actor.role === "ai_assistant" || (cmd.visibility === "private_draft" && isClientBrainRole(actor.role))) {
            throw new ProjectBrainDomainError("SCOPE_WIDENING_FORBIDDEN");
          }
        }
        if (cmd.evidenceRefs) this.assertRefsNotRevoked(cmd.evidenceRefs, state);
        if (cmd.sourceRevLinks) {
          for (const link of cmd.sourceRevLinks) {
            const src = state.notesById[link.sourceNoteId];
            if (!src) throw new ProjectBrainDomainError("NOT_FOUND");
            if (link.sourceRev > src.rev) throw new ProjectBrainDomainError("REV_CHANGED");
          }
        }
        return {
          id, projectId: state.projectId, boardId, seq, kind: "board.note_updated", actorId: actor.userId,
          at: now, entityId: existing.id, rev: existing.rev + 1,
          payload: {
            ...(cmd.kind !== undefined ? { kind: cmd.kind } : {}),
            ...(cmd.title !== undefined ? { title: cmd.title } : {}),
            ...(cmd.preview !== undefined ? { preview: cmd.preview } : {}),
            ...(cmd.body !== undefined ? { body: cmd.body } : {}),
            ...(cmd.visibility !== undefined ? { visibility: cmd.visibility } : {}),
            ...(cmd.evidenceRefs !== undefined ? { evidenceRefs: cmd.evidenceRefs } : {}),
            ...(cmd.sourceRevLinks !== undefined ? { sourceRevLinks: cmd.sourceRevLinks } : {}),
          },
          causationId, visibility: toEventVis(cmd.visibility ?? existing.visibility), requiredGrantPurpose: "joint_delivery",
        };
      }

      case "move_note": {
        const existing = state.notesById[cmd.noteId];
        if (!existing || existing.archivedAt !== null) throw new ProjectBrainDomainError("NOT_FOUND");
        if (existing.rev !== cmd.expectedRev) throw new ProjectBrainDomainError("REV_CHANGED");
        return {
          id, projectId: state.projectId, boardId, seq, kind: "board.note_moved", actorId: actor.userId,
          at: now, entityId: existing.id, rev: existing.rev + 1,
          payload: {
            x: cmd.x, y: cmd.y,
            ...(cmd.width !== undefined ? { width: cmd.width } : {}),
            ...(cmd.height !== undefined ? { height: cmd.height } : {}),
            ...(cmd.rotationDeg !== undefined ? { rotationDeg: cmd.rotationDeg } : {}),
            ...(cmd.sheetIndex !== undefined ? { sheetIndex: cmd.sheetIndex } : {}),
          },
          causationId, visibility: toEventVis(existing.visibility), requiredGrantPurpose: "joint_delivery",
        };
      }

      case "archive_note": {
        const existing = state.notesById[cmd.noteId];
        if (!existing || existing.archivedAt !== null) throw new ProjectBrainDomainError("NOT_FOUND");
        if (existing.rev !== cmd.expectedRev) throw new ProjectBrainDomainError("REV_CHANGED");
        return {
          id, projectId: state.projectId, boardId, seq, kind: "board.note_archived", actorId: actor.userId,
          at: now, entityId: existing.id, rev: existing.rev + 1, payload: { archivedAt: now },
          causationId, visibility: toEventVis(existing.visibility), requiredGrantPurpose: "joint_delivery",
        };
      }

      case "create_edge": {
        if (state.edgesById[cmd.edgeId]) throw new ProjectBrainDomainError("REV_CHANGED");
        const fromNote = state.notesById[cmd.fromNoteId];
        const toNote = state.notesById[cmd.toNoteId];
        if (!fromNote || !toNote || fromNote.archivedAt !== null || toNote.archivedAt !== null) {
          throw new ProjectBrainDomainError("NOT_FOUND");
        }
        const existingEdges = state.edgeOrder.map((eid) => state.edgesById[eid]).filter((e): e is PB.BoardEdge => e !== undefined);
        const check = PB.validateBoardEdge({ kind: cmd.kind, fromNoteId: cmd.fromNoteId, toNoteId: cmd.toNoteId, sourceRev: cmd.sourceRev }, existingEdges);
        if (!check.valid) {
          throw new ProjectBrainDomainError(check.reason === "MISSING_SOURCE_REV" ? "MISSING_EVIDENCE" : "INVALID_DAG_DEPENDENCY", { reason: check.reason });
        }
        if (cmd.kind === "reference" && (cmd.sourceRev ?? 0) > Math.max(fromNote.rev, toNote.rev)) {
          throw new ProjectBrainDomainError("REV_CHANGED");
        }
        const edge: PB.BoardEdge = cmd.kind === "reference"
          ? { id: cmd.edgeId, boardId, projectId: state.projectId, kind: "reference", fromNoteId: cmd.fromNoteId, toNoteId: cmd.toNoteId, sourceRev: cmd.sourceRev!, label: cmd.label ?? null, createdBy: actor.userId, createdAt: now }
          : { id: cmd.edgeId, boardId, projectId: state.projectId, kind: cmd.kind, fromNoteId: cmd.fromNoteId, toNoteId: cmd.toNoteId, sourceRev: null, label: cmd.label ?? null, createdBy: actor.userId, createdAt: now };
        return {
          id, projectId: state.projectId, boardId, seq, kind: "board.edge_created", actorId: actor.userId,
          at: now, entityId: edge.id, rev: 1, payload: { edge }, causationId,
          visibility: fromNote.visibility === "private_draft" || toNote.visibility === "private_draft" ? "private_draft" : "joint_project_room",
          requiredGrantPurpose: "joint_delivery",
        };
      }

      case "remove_edge": {
        const existing = state.edgesById[cmd.edgeId];
        if (!existing) throw new ProjectBrainDomainError("NOT_FOUND");
        return {
          id, projectId: state.projectId, boardId, seq, kind: "board.edge_removed", actorId: actor.userId,
          at: now, entityId: existing.id, rev: 1, payload: { edgeId: existing.id },
          causationId, visibility: "joint_project_room", requiredGrantPurpose: "joint_delivery",
        };
      }

      case "add_comment": {
        if (state.commentsById[cmd.commentId]) throw new ProjectBrainDomainError("REV_CHANGED");
        const targetNote = state.notesById[cmd.noteId];
        if (!targetNote || targetNote.archivedAt !== null) throw new ProjectBrainDomainError("NOT_FOUND");
        if (cmd.pinnedNoteRev > targetNote.rev) throw new ProjectBrainDomainError("REV_CHANGED");
        const comment: PB.NoteComment = {
          id: cmd.commentId, noteId: cmd.noteId, boardId, projectId: state.projectId,
          authorId: actor.userId, authorDisplayName: actor.displayName, body: cmd.body,
          pinnedNoteRev: cmd.pinnedNoteRev, createdAt: now, resolvedAt: null,
        };
        return {
          id, projectId: state.projectId, boardId, seq, kind: "board.comment_added", actorId: actor.userId,
          at: now, entityId: comment.id, rev: 1, payload: { comment },
          causationId, visibility: toEventVis(targetNote.visibility), requiredGrantPurpose: "joint_delivery",
        };
      }

      case "record_vote": {
        if (actor.role === "ai_assistant") throw new ProjectBrainDomainError("HUMAN_ONLY_AI_FORBIDDEN");
        const targetNote = state.notesById[cmd.noteId];
        if (!targetNote || targetNote.archivedAt !== null) throw new ProjectBrainDomainError("NOT_FOUND");
        const alreadyVoted = state.votes.some((v) => v.noteId === cmd.noteId && v.userId === actor.userId);
        return {
          id, projectId: state.projectId, boardId, seq, kind: "board.vote_recorded", actorId: actor.userId,
          at: now, entityId: cmd.noteId, rev: targetNote.rev,
          payload: { noteId: cmd.noteId, userId: actor.userId, action: alreadyVoted ? "toggled_off" : "added", added: !alreadyVoted, autoPromotesDecision: false },
          causationId, visibility: toEventVis(targetNote.visibility), requiredGrantPurpose: "joint_delivery",
        };
      }

      case "raise_blocking_objection": {
        if (actor.role === "ai_assistant") throw new ProjectBrainDomainError("HUMAN_ONLY_AI_FORBIDDEN");
        if (state.objectionsById[cmd.objectionId]) throw new ProjectBrainDomainError("REV_CHANGED");
        if (cmd.targetKind === "note") {
          const note = state.notesById[cmd.targetId];
          if (!note || note.archivedAt !== null) throw new ProjectBrainDomainError("NOT_FOUND");
        } else if (!state.stepRunsByCode[cmd.targetId]) {
          throw new ProjectBrainDomainError("NOT_FOUND");
        }
        const objection: PB.BlockingObjection = {
          id: cmd.objectionId, projectId: state.projectId, boardId, targetKind: cmd.targetKind,
          targetId: cmd.targetId, status: "open", reason: cmd.reason, raisedByUserId: actor.userId,
          backupApproverUserId: cmd.backupApproverUserId, ownerUserId: cmd.ownerUserId,
          ownerResponse: null, ownerRespondedAt: null, resolvedByUserId: null, resolutionSummary: null,
          createdAt: now, resolvedAt: null,
        };
        return {
          id, projectId: state.projectId, boardId, seq, kind: "board.objection_raised", actorId: actor.userId,
          at: now, entityId: objection.id, rev: 1, payload: { objection },
          causationId, visibility: "joint_project_room", requiredGrantPurpose: "joint_delivery",
        };
      }

      case "respond_blocking_objection": {
        if (actor.role === "ai_assistant") throw new ProjectBrainDomainError("HUMAN_ONLY_AI_FORBIDDEN");
        const existing = state.objectionsById[cmd.objectionId];
        if (!existing) throw new ProjectBrainDomainError("NOT_FOUND");
        if (existing.status === "resolved") throw new ProjectBrainDomainError("REV_CHANGED");
        if (existing.ownerUserId !== actor.userId) throw new ProjectBrainDomainError("SCOPE_WIDENING_FORBIDDEN");
        return {
          id, projectId: state.projectId, boardId, seq, kind: "board.objection_responded", actorId: actor.userId,
          at: now, entityId: existing.id, rev: 2, payload: { ownerResponse: cmd.ownerResponse },
          causationId, visibility: "joint_project_room", requiredGrantPurpose: "joint_delivery",
        };
      }

      case "resolve_blocking_objection": {
        const existing = state.objectionsById[cmd.objectionId];
        if (!existing) throw new ProjectBrainDomainError("NOT_FOUND");
        const check = PB.canResolveBlockingObjection({ objection: existing, actorUserId: actor.userId, actorRole: actor.role });
        if (!check.allowed) throw new ProjectBrainDomainError(check.errorCode, { reason: check.reason });
        return {
          id, projectId: state.projectId, boardId, seq, kind: "board.objection_resolved", actorId: actor.userId,
          at: now, entityId: existing.id, rev: 3, payload: { resolutionSummary: cmd.resolutionSummary },
          causationId, visibility: "joint_project_room", requiredGrantPurpose: "joint_delivery",
        };
      }
    }
  }

  /* ── 6. createAiRun (Constrained AI + 09.2/09.3 Hard Kill Switch) ───────── */

  async createAiRun(scope: ProjectBrainRequestScope, rawInput: CreateAiRunInput): Promise<CreateAiRunOutput> {
    const input = PB.operations.createAiRun.in.parse(rawInput);
    const idempotencyKey = this.resolveIdempotencyKey(scope, input.idempotencyKey);

    // HARD ZERO-LLM KILL SWITCH FIRST (AT-16): 09.2 and 09.3 never invoke any model.
    if (!PB.assertAiPermittedForBrainStep(input.brainStepCode).ok || S00_STEP_CONTRACT_BY_CODE[input.brainStepCode].aiPermittedMode === "none") {
      throw new ProjectBrainDomainError("HUMAN_ONLY_AI_FORBIDDEN");
    }
    const injectionViolation = detectPromptInjectionViolation(input.instruction);
    if (injectionViolation !== null) throw new ProjectBrainDomainError(injectionViolation);

    const payloadDigest = computeCanonicalPayloadDigest({ projectId: scope.projectId, ...input, idempotencyKey: undefined });

    return this.repo.withLockedProjectBrain(scope, "write", async (tx) => {
      const receipt = await tx.findIdempotencyReceipt("createAiRun", idempotencyKey);
      if (receipt) {
        if (receipt.payloadDigest !== payloadDigest) throw new ProjectBrainDomainError("KEY_REUSED");
        return PB.operations.createAiRun.out.parse(receipt.responseBody);
      }

      const currentState = await tx.loadStateAtSeq();
      if (!currentState.bootstrapped || currentState.boardId !== input.boardId || !currentState.stepRunsByCode[input.brainStepCode]) {
        throw new ProjectBrainDomainError("NOT_FOUND");
      }
      const actor = this.resolveActorGrant(scope.projectId, scope.userId, currentState, scope.requestedRole);
      this.assertNotRevokedConsultant(currentState, actor);
      if (!actor.allowedBoundaries.includes(input.boundary)) throw new ProjectBrainDomainError("SCOPE_WIDENING_FORBIDDEN");
      this.assertRefsNotRevoked(input.pickedEvidenceRefs, currentState);

      let retrievedNotes: PB.BoardNote[] = [];
      if (input.scope === "picked_only") {
        if (input.pickedNoteIds.length === 0 && input.pickedEvidenceRefs.length === 0) throw new ProjectBrainDomainError("MISSING_EVIDENCE");
        for (const pickedId of [...new Set(input.pickedNoteIds)]) {
          const note = currentState.notesById[pickedId];
          if (!note || note.archivedAt !== null) throw new ProjectBrainDomainError("NOT_FOUND");
          if (!canViewerAccessNoteByIntersection(note, currentState.noteMetaById[note.id], currentState, currentState, actor)) {
            throw new ProjectBrainDomainError("SCOPE_WIDENING_FORBIDDEN");
          }
          this.assertRefsNotRevoked(note.evidenceRefs, currentState);
          retrievedNotes.push(note);
        }
      } else {
        retrievedNotes = currentState.noteOrder
          .map((id) => currentState.notesById[id])
          .filter((n): n is PB.BoardNote => Boolean(n && n.archivedAt === null))
          .filter((n) => canViewerAccessNoteByIntersection(n, currentState.noteMetaById[n.id], currentState, currentState, actor))
          .filter((n) => !n.evidenceRefs.some((r) => r.revokedAt !== null || Boolean(currentState.revokedAssetIds[r.assetId])));
        if (retrievedNotes.length === 0 && input.pickedEvidenceRefs.length === 0) throw new ProjectBrainDomainError("MISSING_EVIDENCE");
      }

      const retrievedIdSet = new Set(retrievedNotes.map((n) => n.id));
      const visibleEdges = currentState.edgeOrder
        .map((id) => currentState.edgesById[id])
        .filter((e): e is PB.BoardEdge => Boolean(e && retrievedIdSet.has(e.fromNoteId) && retrievedIdSet.has(e.toNoteId)));

      const synthesis = await this.aiModel.synthesize({
        orgId: scope.orgId, projectId: scope.projectId, brainStepCode: input.brainStepCode,
        mode: input.mode, scope: input.scope, instruction: input.instruction,
        retrievedNotes, extraEvidenceRefs: input.pickedEvidenceRefs, visibleEdges,
      });

      const now = scope.nowIso ?? new Date().toISOString();
      const aiRunId = `air_${randomUUID().replace(/-/g, "")}`;
      const draftNoteId = `note_ai_${aiRunId}`;
      const draftNote: PB.BoardNote = {
        id: draftNoteId, boardId: input.boardId, projectId: scope.projectId,
        kind: synthesis.conflictsJuxtaposed.length > 0 ? "conflict" : "idea",
        title: `AI Draft (${input.brainStepCode})`, preview: synthesis.synthesisMarkdown.slice(0, 280),
        body: synthesis.synthesisMarkdown.slice(0, 20000), x: PB.A1_PAPER_CENTER_X, y: PB.A1_PAPER_CENTER_Y,
        width: PB.A1_NOTE_DEFAULT_WIDTH, height: PB.A1_NOTE_DEFAULT_HEIGHT, rotationDeg: 0, sheetIndex: 0,
        authorId: scope.userId, authorDisplayName: "AI Collaboration Assistant", visibility: "private_draft",
        rev: 1, archivedAt: null,
        evidenceRefs: [...retrievedNotes.flatMap((n) => n.evidenceRefs), ...input.pickedEvidenceRefs],
        sourceRevLinks: retrievedNotes.map((n) => ({ sourceNoteId: n.id, sourceRev: n.rev })),
        voteUserIds: [], commentCount: 0, openBlockingObjectionCount: 0, createdAt: now, updatedAt: now,
      };
      const aiRunRecord: ProjectBrainAiRunRecord = {
        aiRunId, projectId: scope.projectId, boardId: input.boardId, brainStepCode: input.brainStepCode,
        mode: input.mode, scope: input.scope, pickedNoteIds: [...input.pickedNoteIds],
        retrievedNoteIds: retrievedNotes.map((n) => n.id), instruction: input.instruction,
        boundary: input.boundary, draftVisibility: "private_draft", draftNoteId,
        synthesisMarkdown: synthesis.synthesisMarkdown, citations: synthesis.citations,
        conflictsJuxtaposed: synthesis.conflictsJuxtaposed, actorId: scope.userId, createdAt: now,
      };

      const event: PB.ProjectBrainEventEnvelope = {
        id: newEventId(), projectId: scope.projectId, boardId: input.boardId, seq: currentState.latestSeq + 1,
        kind: "ai_run.created", actorId: scope.userId, at: now, entityId: aiRunId, rev: 1,
        payload: { aiRun: aiRunRecord, draftNote }, causationId: idempotencyKey,
        visibility: "private_draft", requiredGrantPurpose: "member_execution",
      };

      const nextState = await this.commitEvents(tx, currentState, [event]);
      const response = PB.operations.createAiRun.out.parse({
        aiRunId, projectId: scope.projectId, brainStepCode: input.brainStepCode,
        mode: input.mode, scope: input.scope, draftVisibility: "private_draft",
        latestSeq: nextState.latestSeq, createdAt: now,
      });
      await tx.saveIdempotencyReceipt({ operationName: "createAiRun", idempotencyKey, actorId: scope.userId, payloadDigest, appliedSeq: nextState.latestSeq, responseBody: response });
      return response;
    });
  }

  async getAiRunRecord(scope: ProjectBrainRequestScope, aiRunId: string): Promise<ProjectBrainAiRunRecord> {
    return this.repo.withLockedProjectBrain(scope, "read", async (tx) => {
      const state = await tx.loadStateAtSeq();
      const record = state.aiRunsById[aiRunId];
      if (!record) throw new ProjectBrainDomainError("NOT_FOUND");
      const viewer = this.resolveActorGrant(scope.projectId, scope.userId, state, scope.requestedRole);
      if (isClientBrainRole(viewer.role)) throw new ProjectBrainDomainError("SCOPE_WIDENING_FORBIDDEN");
      return record;
    });
  }

  /* ── 7. createArtifact ──────────────────────────────────────────────────── */

  async createArtifact(scope: ProjectBrainRequestScope, rawInput: CreateArtifactInput): Promise<CreateArtifactOutput> {
    const input = PB.operations.createArtifact.in.parse(rawInput);
    const idempotencyKey = this.resolveIdempotencyKey(scope, input.idempotencyKey);
    const payloadDigest = computeCanonicalPayloadDigest({ projectId: scope.projectId, ...input, idempotencyKey: undefined });

    return this.repo.withLockedProjectBrain(scope, "write", async (tx) => {
      const receipt = await tx.findIdempotencyReceipt("createArtifact", idempotencyKey);
      if (receipt) {
        if (receipt.payloadDigest !== payloadDigest) throw new ProjectBrainDomainError("KEY_REUSED");
        return PB.operations.createArtifact.out.parse(receipt.responseBody);
      }

      const currentState = await tx.loadStateAtSeq();
      if (!currentState.bootstrapped || !currentState.stepRunsByCode[input.brainStepCode]) throw new ProjectBrainDomainError("NOT_FOUND");
      const actor = this.resolveActorGrant(scope.projectId, scope.userId, currentState, scope.requestedRole);
      if (actor.role === "ai_assistant" && !PB.isAiAllowedForBrainStep(input.brainStepCode)) throw new ProjectBrainDomainError("HUMAN_ONLY_AI_FORBIDDEN");
      this.assertNotRevokedConsultant(currentState, actor);
      if (!actor.allowedBoundaries.includes(input.visibility)) throw new ProjectBrainDomainError("SCOPE_WIDENING_FORBIDDEN");
      this.assertRefsNotRevoked(input.evidenceRefs, currentState);

      for (const noteId of input.sourceNoteIds) {
        const note = currentState.notesById[noteId];
        if (!note) throw new ProjectBrainDomainError("NOT_FOUND");
        if (!canViewerAccessNoteByIntersection(note, currentState.noteMetaById[note.id], currentState, currentState, actor)) {
          throw new ProjectBrainDomainError("SCOPE_WIDENING_FORBIDDEN");
        }
      }

      const expectedDigest = computeArtifactContentDigest(input.contentMarkdown, input.evidenceRefs);
      if (input.contentDigest !== expectedDigest) throw new ProjectBrainDomainError("DIGEST_MISMATCH");

      const artifactId = currentState.artifactIdByStepCode[input.brainStepCode] ?? `art_${scope.projectId}_${input.brainStepCode.replace(".", "_")}`;
      const artifactRev = (currentState.artifactLatestRevById[artifactId] ?? 0) + 1;
      const now = scope.nowIso ?? new Date().toISOString();
      const artifactRecord: ProjectBrainArtifactRevisionRecord = {
        artifactId, artifactRev, projectId: scope.projectId, brainStepCode: input.brainStepCode,
        title: input.title, format: input.format, contentMarkdown: input.contentMarkdown,
        contentDigest: expectedDigest, evidenceRefs: [...input.evidenceRefs], sourceNoteIds: [...input.sourceNoteIds],
        visibility: input.visibility, authorId: scope.userId,
        blindDrillScorecard: input.brainStepCode === "09.2" ? extractBlindDrillScorecard(input.contentMarkdown) : null,
        createdAt: now,
      };

      const event: PB.ProjectBrainEventEnvelope = {
        id: newEventId(), projectId: scope.projectId, boardId: currentState.boardId, seq: currentState.latestSeq + 1,
        kind: "artifact.created", actorId: scope.userId, at: now, entityId: artifactId, rev: artifactRev,
        payload: { artifact: artifactRecord }, causationId: idempotencyKey,
        visibility: input.visibility, requiredGrantPurpose: "joint_delivery",
      };

      const nextState = await this.commitEvents(tx, currentState, [event]);
      const response = PB.operations.createArtifact.out.parse({
        artifactId, artifactRev, brainStepCode: input.brainStepCode,
        contentDigest: expectedDigest, latestSeq: nextState.latestSeq, createdAt: now,
      });
      await tx.saveIdempotencyReceipt({ operationName: "createArtifact", idempotencyKey, actorId: scope.userId, payloadDigest, appliedSeq: nextState.latestSeq, responseBody: response });
      return response;
    });
  }

  /* ── 8. submitBrainStep ─────────────────────────────────────────────────── */

  async submitBrainStep(scope: ProjectBrainRequestScope, rawParams: SubmitBrainStepParams, rawInput: SubmitBrainStepInput): Promise<SubmitBrainStepOutput> {
    const params = PB.operations.submitBrainStep.params.parse(rawParams);
    const input = PB.operations.submitBrainStep.in.parse(rawInput);
    const idempotencyKey = this.resolveIdempotencyKey(scope, input.idempotencyKey);
    const payloadDigest = computeCanonicalPayloadDigest({ ...params, ...input, idempotencyKey: undefined });

    return this.repo.withLockedProjectBrain(scope, "write", async (tx) => {
      const receipt = await tx.findIdempotencyReceipt("submitBrainStep", idempotencyKey);
      if (receipt) {
        if (receipt.payloadDigest !== payloadDigest) throw new ProjectBrainDomainError("KEY_REUSED");
        return PB.operations.submitBrainStep.out.parse(receipt.responseBody);
      }

      const currentState = await tx.loadStateAtSeq();
      const stepRun = currentState.bootstrapped ? currentState.stepRunsByCode[params.brainStepCode] : undefined;
      if (!stepRun) throw new ProjectBrainDomainError("NOT_FOUND");

      const actor = this.resolveActorGrant(scope.projectId, scope.userId, currentState, scope.requestedRole);
      if (actor.role === "ai_assistant") throw new ProjectBrainDomainError("HUMAN_ONLY_AI_FORBIDDEN");
      this.assertNotRevokedConsultant(currentState, actor);

      const selectedSet = new Set<PB.BrainStepCode>(currentState.selectedStepCodes);
      if (!areDirectUpstreamsAccepted(params.brainStepCode, selectedSet, currentState.stepRunsByCode)) {
        throw new ProjectBrainDomainError("INVALID_DAG_DEPENDENCY");
      }
      if (input.expectedAttempt !== stepRun.attempt) throw new ProjectBrainDomainError("REV_CHANGED");

      const artifactRecord = currentState.artifactRevisionsByKey[`${input.deliverableArtifactId}@${input.deliverableArtifactRev}`];
      if (!artifactRecord || artifactRecord.brainStepCode !== params.brainStepCode) throw new ProjectBrainDomainError("NOT_FOUND");
      if (artifactRecord.contentDigest !== input.deliverableDigest) throw new ProjectBrainDomainError("DIGEST_MISMATCH");

      this.assertRefsNotRevoked([...input.evidenceRefs, ...artifactRecord.evidenceRefs], currentState);
      if (stepRun.openBlockingObjectionCount > 0 || artifactRecord.sourceNoteIds.some((nid) => (currentState.notesById[nid]?.openBlockingObjectionCount ?? 0) > 0)) {
        throw new ProjectBrainDomainError("BLOCKING_OBJECTION_OPEN");
      }

      let curState: PB.BrainStepState = stepRun.state;
      let attempt = stepRun.attempt;
      if (curState === "ready" || curState === "returned" || curState === "needs_review") {
        const draftStep = PB.transitionBrainStepState({
          current: { brainStepCode: params.brainStepCode, state: curState, attempt, openBlockingObjectionCount: stepRun.openBlockingObjectionCount, submitterNaturalPersonId: actor.naturalPersonId, evidenceCount: input.evidenceRefs.length },
          to: "drafting", actorNaturalPersonId: actor.naturalPersonId, actorRole: actor.role, upstreamAccepted: true,
        });
        if (!draftStep.ok) throw new ProjectBrainDomainError(draftStep.errorCode);
        curState = draftStep.state;
        attempt = draftStep.attempt;
      }

      const submitStep = PB.transitionBrainStepState({
        current: { brainStepCode: params.brainStepCode, state: curState, attempt, openBlockingObjectionCount: stepRun.openBlockingObjectionCount, submitterNaturalPersonId: actor.naturalPersonId, evidenceCount: input.evidenceRefs.length },
        to: "submitted", actorNaturalPersonId: actor.naturalPersonId, actorRole: actor.role, upstreamAccepted: true, requireEvidenceOnSubmit: true,
      });
      if (!submitStep.ok) throw new ProjectBrainDomainError(submitStep.errorCode);

      const now = scope.nowIso ?? new Date().toISOString();
      const submissionId = `sub_${randomUUID().replace(/-/g, "")}`;
      const submission: ProjectBrainSubmissionRecord = {
        submissionId, projectId: scope.projectId, brainStepCode: params.brainStepCode, attempt: submitStep.attempt,
        deliverableArtifactId: input.deliverableArtifactId, deliverableArtifactRev: input.deliverableArtifactRev,
        deliverableDigest: input.deliverableDigest, evidenceRefs: [...input.evidenceRefs], submissionNote: input.submissionNote,
        submitterUserId: actor.userId, submitterNaturalPersonId: actor.naturalPersonId, submittedAt: now,
        status: "pending", reviewerUserId: null, reviewerNaturalPersonId: null, decision: null, rationale: null, decidedAt: null,
      };

      const event: PB.ProjectBrainEventEnvelope = {
        id: newEventId(), projectId: scope.projectId, boardId: currentState.boardId, seq: currentState.latestSeq + 1,
        kind: "brain_step.submitted", actorId: actor.userId, at: now, entityId: submissionId, rev: submitStep.attempt,
        payload: { submission }, causationId: idempotencyKey,
        visibility: currentState.activeBoundary, requiredGrantPurpose: "joint_delivery",
      };

      const nextState = await this.commitEvents(tx, currentState, [event]);
      const response = PB.operations.submitBrainStep.out.parse({
        submissionId, projectId: scope.projectId, brainStepCode: params.brainStepCode, state: "submitted",
        attempt: submitStep.attempt, submitterNaturalPersonId: actor.naturalPersonId,
        latestSeq: nextState.latestSeq, submittedAt: now,
      });
      await tx.saveIdempotencyReceipt({ operationName: "submitBrainStep", idempotencyKey, actorId: scope.userId, payloadDigest, appliedSeq: nextState.latestSeq, responseBody: response });
      return response;
    });
  }

  /* ── 9. decideSubmission ────────────────────────────────────────────────── */

  async decideSubmission(scope: ProjectBrainRequestScope, rawParams: DecideSubmissionParams, rawInput: DecideSubmissionInput): Promise<DecideSubmissionOutput> {
    const params = PB.operations.decideSubmission.params.parse(rawParams);
    const input = PB.operations.decideSubmission.in.parse(rawInput);
    const idempotencyKey = this.resolveIdempotencyKey(scope, input.idempotencyKey);
    const payloadDigest = computeCanonicalPayloadDigest({ ...params, ...input, idempotencyKey: undefined });

    return this.repo.withLockedProjectBrain(scope, "write", async (tx) => {
      const receipt = await tx.findIdempotencyReceipt("decideSubmission", idempotencyKey);
      if (receipt) {
        if (receipt.payloadDigest !== payloadDigest) throw new ProjectBrainDomainError("KEY_REUSED");
        return PB.operations.decideSubmission.out.parse(receipt.responseBody);
      }

      const currentState = await tx.loadStateAtSeq();
      const submission = currentState.bootstrapped ? currentState.submissionsById[params.submissionId] : undefined;
      const stepRun = submission ? currentState.stepRunsByCode[submission.brainStepCode] : undefined;
      if (!submission || !stepRun) throw new ProjectBrainDomainError("NOT_FOUND");

      const actor = this.resolveActorGrant(scope.projectId, scope.userId, currentState, scope.requestedRole);
      if (actor.role === "ai_assistant") throw new ProjectBrainDomainError("HUMAN_ONLY_AI_FORBIDDEN");
      this.assertNotRevokedConsultant(currentState, actor);

      if (submission.status !== "pending" || stepRun.latestSubmissionId !== submission.submissionId || stepRun.state !== "submitted") {
        throw new ProjectBrainDomainError("REV_CHANGED");
      }
      if (input.deliverableDigest !== submission.deliverableDigest) throw new ProjectBrainDomainError("DIGEST_MISMATCH");
      if (!PB.assertNaturalPersonIndependentReview(submission.submitterNaturalPersonId, actor.naturalPersonId).ok) {
        throw new ProjectBrainDomainError("SELF_REVIEW");
      }

      const artifactRecord = currentState.artifactRevisionsByKey[`${submission.deliverableArtifactId}@${submission.deliverableArtifactRev}`];
      if (!artifactRecord || artifactRecord.contentDigest !== input.deliverableDigest) throw new ProjectBrainDomainError("DIGEST_MISMATCH");

      if (input.decision === "accept") {
        this.assertRefsNotRevoked([...submission.evidenceRefs, ...artifactRecord.evidenceRefs], currentState);
        if (stepRun.openBlockingObjectionCount > 0 || artifactRecord.sourceNoteIds.some((nid) => (currentState.notesById[nid]?.openBlockingObjectionCount ?? 0) > 0)) {
          throw new ProjectBrainDomainError("BLOCKING_OBJECTION_OPEN");
        }
      }

      const targetState: "accepted" | "returned" = input.decision === "accept" ? "accepted" : "returned";
      const transition = PB.transitionBrainStepState({
        current: { brainStepCode: submission.brainStepCode, state: stepRun.state, attempt: stepRun.attempt, openBlockingObjectionCount: stepRun.openBlockingObjectionCount, submitterNaturalPersonId: submission.submitterNaturalPersonId, evidenceCount: submission.evidenceRefs.length },
        to: targetState, actorNaturalPersonId: actor.naturalPersonId, actorRole: actor.role,
      });
      if (!transition.ok) throw new ProjectBrainDomainError(transition.errorCode);

      const now = scope.nowIso ?? new Date().toISOString();
      const event: PB.ProjectBrainEventEnvelope = {
        id: newEventId(), projectId: scope.projectId, boardId: currentState.boardId, seq: currentState.latestSeq + 1,
        kind: "brain_step.decided", actorId: actor.userId, at: now, entityId: submission.submissionId, rev: submission.attempt,
        payload: { submissionId: submission.submissionId, brainStepCode: submission.brainStepCode, decision: input.decision, resultingState: targetState, reviewerUserId: actor.userId, reviewerNaturalPersonId: actor.naturalPersonId, rationale: input.rationale },
        causationId: idempotencyKey, visibility: currentState.activeBoundary, requiredGrantPurpose: "joint_delivery",
      };

      const nextState = await this.commitEvents(tx, currentState, [event]);
      const response = PB.operations.decideSubmission.out.parse({
        submissionId: submission.submissionId, projectId: scope.projectId, brainStepCode: submission.brainStepCode,
        decision: input.decision, resultingState: targetState, attempt: submission.attempt,
        reviewerNaturalPersonId: actor.naturalPersonId, latestSeq: nextState.latestSeq, decidedAt: now,
      });
      await tx.saveIdempotencyReceipt({ operationName: "decideSubmission", idempotencyKey, actorId: scope.userId, payloadDigest, appliedSeq: nextState.latestSeq, responseBody: response });
      return response;
    });
  }

  /* ── 10. executeRelease & Anomaly Rollback ──────────────────────────────── */

  async executeRelease(scope: ProjectBrainRequestScope, rawParams: ExecuteReleaseParams, rawInput: ExecuteReleaseInput): Promise<ExecuteReleaseOutput> {
    const params = PB.operations.executeRelease.params.parse(rawParams);
    const input = PB.operations.executeRelease.in.parse(rawInput);
    const idempotencyKey = this.resolveIdempotencyKey(scope, input.idempotencyKey);
    const payloadDigest = computeCanonicalPayloadDigest({ ...params, ...input, idempotencyKey: undefined });

    return this.repo.withLockedProjectBrain(scope, "write", async (tx) => {
      const receipt = await tx.findIdempotencyReceipt("executeRelease", idempotencyKey);
      if (receipt) {
        if (receipt.payloadDigest !== payloadDigest) throw new ProjectBrainDomainError("KEY_REUSED");
        return PB.operations.executeRelease.out.parse(receipt.responseBody);
      }

      const currentState = await tx.loadStateAtSeq();
      if (!currentState.bootstrapped || !currentState.stepRunsByCode["08.3"]) throw new ProjectBrainDomainError("NOT_FOUND");
      const executor = this.resolveActorGrant(scope.projectId, scope.userId, currentState, scope.requestedRole);
      if (executor.role === "ai_assistant") throw new ProjectBrainDomainError("HUMAN_ONLY_AI_FORBIDDEN");
      this.assertNotRevokedConsultant(currentState, executor);
      if (!executor.hasReleaseExecutionGrant) throw new ProjectBrainDomainError("SCOPE_WIDENING_FORBIDDEN");
      if (currentState.releasesById[params.releaseId]) throw new ProjectBrainDomainError("REV_CHANGED");

      const selectedSet = new Set<PB.BrainStepCode>(currentState.selectedStepCodes);
      if (!areDirectUpstreamsAccepted("08.3", selectedSet, currentState.stepRunsByCode)) throw new ProjectBrainDomainError("INVALID_DAG_DEPENDENCY");
      if ((["08.1", "08.2", "08.3"] as const).some((c) => (currentState.stepRunsByCode[c]?.openBlockingObjectionCount ?? 0) > 0)) {
        throw new ProjectBrainDomainError("BLOCKING_OBJECTION_OPEN");
      }

      const bizSigner = this.resolveActorGrant(scope.projectId, input.businessSignoffUserId, currentState);
      const itSigner = this.resolveActorGrant(scope.projectId, input.itSignoffUserId, currentState);
      if (bizSigner.role === "ai_assistant" || itSigner.role === "ai_assistant") throw new ProjectBrainDomainError("HUMAN_ONLY_AI_FORBIDDEN");
      if (!PB.assertNaturalPersonIndependentReview(bizSigner.naturalPersonId, itSigner.naturalPersonId).ok) throw new ProjectBrainDomainError("SELF_REVIEW");
      if (bizSigner.role !== "sponsor_business_lead" || itSigner.role !== "client_it_data_owner") throw new ProjectBrainDomainError("DUAL_SIGNATURE_REQUIRED");

      const now = scope.nowIso ?? new Date().toISOString();
      const nowMs = Date.parse(now);
      const staged = this.stagedReleases.get(`${scope.projectId}::${params.releaseId}`);
      if (staged) {
        if (staged.businessSignerUserId !== input.businessSignoffUserId || staged.itSignerUserId !== input.itSignoffUserId) {
          throw new ProjectBrainDomainError("DUAL_SIGNATURE_REQUIRED");
        }
        if (staged.packetDigest !== input.packetDigest || staged.businessSignedDigest !== input.packetDigest ||
            staged.itSignedDigest !== input.packetDigest || staged.rollbackPlanRef !== input.rollbackPlanRef) {
          throw new ProjectBrainDomainError("DIGEST_MISMATCH");
        }
        if ((staged.authorizedExecutorUserIds.length > 0 && !staged.authorizedExecutorUserIds.includes(executor.userId)) ||
            input.firstWaveSampleLimit > staged.quotaSampleCap || nowMs < Date.parse(staged.windowOpensAt) || nowMs > Date.parse(staged.windowClosesAt)) {
          throw new ProjectBrainDomainError("SCOPE_WIDENING_FORBIDDEN");
        }
      } else {
        const s082 = currentState.stepRunsByCode["08.2"];
        const art082 = s082?.deliverableArtifactId && s082.deliverableArtifactRev
          ? currentState.artifactRevisionsByKey[`${s082.deliverableArtifactId}@${s082.deliverableArtifactRev}`]
          : undefined;
        if (art082 && art082.contentDigest !== input.packetDigest) throw new ProjectBrainDomainError("DIGEST_MISMATCH");
      }

      const releaseRecord: ProjectBrainReleaseExecutionRecord = {
        releaseId: params.releaseId, projectId: scope.projectId, brainStepCode: "08.3",
        packetDigest: input.packetDigest, businessSignoffUserId: input.businessSignoffUserId,
        itSignoffUserId: input.itSignoffUserId, executedByUserId: executor.userId,
        rollbackPlanRef: input.rollbackPlanRef, firstWaveSampleLimit: input.firstWaveSampleLimit,
        state: "accepted", anomalyReason: null, manualTicketFallbackId: null,
        terminalRollbackReceipts: [], executedAt: now, stoppedAt: null,
      };

      const event: PB.ProjectBrainEventEnvelope = {
        id: newEventId(), projectId: scope.projectId, boardId: currentState.boardId, seq: currentState.latestSeq + 1,
        kind: "release.executed", actorId: executor.userId, at: now, entityId: params.releaseId, rev: 1,
        payload: { release: releaseRecord, itNaturalPersonId: itSigner.naturalPersonId },
        causationId: idempotencyKey, visibility: "client_operations", requiredGrantPurpose: "client_operation",
      };

      const nextState = await this.commitEvents(tx, currentState, [event]);
      const response = PB.operations.executeRelease.out.parse({
        releaseId: params.releaseId, projectId: scope.projectId, brainStepCode: "08.3",
        packetDigest: input.packetDigest, businessSignoffUserId: input.businessSignoffUserId,
        itSignoffUserId: input.itSignoffUserId, state: "accepted", latestSeq: nextState.latestSeq, executedAt: now,
      });
      await tx.saveIdempotencyReceipt({ operationName: "executeRelease", idempotencyKey, actorId: executor.userId, payloadDigest, appliedSeq: nextState.latestSeq, responseBody: response });
      return response;
    });
  }

  async triggerReleaseAnomalyRollback(scope: ProjectBrainRequestScope, input: {
    readonly idempotencyKey: string;
    readonly releaseId: string;
    readonly anomalyReason: string;
    readonly manualTicketFallbackId: string;
    readonly terminalReceipts: readonly { readonly terminalId: string; readonly rolledBackAt: string; readonly elapsedSeconds: number; readonly receiptRef: string }[];
  }): Promise<ProjectBrainReleaseExecutionRecord> {
    if (input.terminalReceipts.length === 0) throw new ProjectBrainDomainError("MISSING_EVIDENCE");
    for (const r of input.terminalReceipts) {
      if (r.elapsedSeconds < 0 || r.elapsedSeconds > 300) throw new ProjectBrainDomainError("TEMP_UNAVAILABLE", { terminalId: r.terminalId, elapsedSeconds: r.elapsedSeconds });
    }
    return this.repo.withLockedProjectBrain(scope, "write", async (tx) => {
      const currentState = await tx.loadStateAtSeq();
      const existing = currentState.releasesById[input.releaseId];
      if (!existing) throw new ProjectBrainDomainError("NOT_FOUND");
      const actor = this.resolveActorGrant(scope.projectId, scope.userId, currentState, scope.requestedRole);
      if (actor.role === "ai_assistant") throw new ProjectBrainDomainError("HUMAN_ONLY_AI_FORBIDDEN");

      const now = scope.nowIso ?? new Date().toISOString();
      const verifiedReceipts: ProjectBrainTerminalRollbackReceipt[] = input.terminalReceipts.map((r) => ({ ...r, verifiedWithinFiveMinutes: r.elapsedSeconds <= 300 }));
      const updatedRelease: ProjectBrainReleaseExecutionRecord = {
        ...existing, state: "stopped", anomalyReason: input.anomalyReason,
        manualTicketFallbackId: input.manualTicketFallbackId, terminalRollbackReceipts: verifiedReceipts, stoppedAt: now,
      };
      const event: PB.ProjectBrainEventEnvelope = {
        id: newEventId(), projectId: scope.projectId, boardId: currentState.boardId, seq: currentState.latestSeq + 1,
        kind: "release.executed", actorId: actor.userId, at: now, entityId: input.releaseId, rev: 2,
        payload: { release: updatedRelease }, causationId: input.idempotencyKey,
        visibility: "client_operations", requiredGrantPurpose: "client_operation",
      };
      await this.commitEvents(tx, currentState, [event]);
      return updatedRelease;
    });
  }

  /* ── 11. completeHandover, Revocation Cascade & Blank Template Export ───── */

  async completeHandover(scope: ProjectBrainRequestScope, rawParams: CompleteHandoverParams, rawInput: CompleteHandoverInput): Promise<CompleteHandoverOutput> {
    const params = PB.operations.completeHandover.params.parse(rawParams);
    const input = PB.operations.completeHandover.in.parse(rawInput);
    const idempotencyKey = this.resolveIdempotencyKey(scope, input.idempotencyKey);
    if (scope.requestedRole === "ai_assistant" && !PB.assertAiPermittedForBrainStep("09.3").ok) {
      throw new ProjectBrainDomainError("HUMAN_ONLY_AI_FORBIDDEN");
    }
    const payloadDigest = computeCanonicalPayloadDigest({ ...params, ...input, idempotencyKey: undefined });

    return this.repo.withLockedProjectBrain(scope, "write", async (tx) => {
      const receipt = await tx.findIdempotencyReceipt("completeHandover", idempotencyKey);
      if (receipt) {
        if (receipt.payloadDigest !== payloadDigest) throw new ProjectBrainDomainError("KEY_REUSED");
        return PB.operations.completeHandover.out.parse(receipt.responseBody);
      }

      const currentState = await tx.loadStateAtSeq();
      if (!currentState.bootstrapped || !currentState.stepRunsByCode["09.3"]) throw new ProjectBrainDomainError("NOT_FOUND");
      const actor = this.resolveActorGrant(scope.projectId, scope.userId, currentState, scope.requestedRole);
      if (actor.role === "ai_assistant") throw new ProjectBrainDomainError("HUMAN_ONLY_AI_FORBIDDEN");
      if (currentState.handoversById[params.handoverId]) throw new ProjectBrainDomainError("REV_CHANGED");

      const step091 = currentState.stepRunsByCode["09.1"];
      if (!step091 || step091.state !== "accepted") throw new ProjectBrainDomainError("INVALID_DAG_DEPENDENCY");
      if ((["09.1", "09.2", "09.3"] as const).some((c) => (currentState.stepRunsByCode[c]?.openBlockingObjectionCount ?? 0) > 0)) {
        throw new ProjectBrainDomainError("BLOCKING_OBJECTION_OPEN");
      }

      const latestBlindRev = currentState.artifactLatestRevById[input.blindDrillArtifactId] ?? 0;
      const blindArtifact = latestBlindRev > 0 ? currentState.artifactRevisionsByKey[`${input.blindDrillArtifactId}@${latestBlindRev}`] : undefined;
      if (!blindArtifact || blindArtifact.brainStepCode !== "09.2") throw new ProjectBrainDomainError("BLIND_DRILL_INCOMPLETE");
      if (blindArtifact.contentDigest !== input.blindDrillDigest) throw new ProjectBrainDomainError("DIGEST_MISMATCH");

      const step092 = currentState.stepRunsByCode["09.2"];
      if (!step092 || step092.state !== "accepted" || !isBlindDrillComplete(blindArtifact.blindDrillScorecard)) {
        throw new ProjectBrainDomainError("BLIND_DRILL_INCOMPLETE");
      }

      const bizSigner = this.resolveActorGrant(scope.projectId, input.clientBusinessSignerUserId, currentState);
      const itSigner = this.resolveActorGrant(scope.projectId, input.clientItSignerUserId, currentState);
      if (bizSigner.role === "ai_assistant" || itSigner.role === "ai_assistant") throw new ProjectBrainDomainError("HUMAN_ONLY_AI_FORBIDDEN");
      if (!PB.assertNaturalPersonIndependentReview(bizSigner.naturalPersonId, itSigner.naturalPersonId).ok) throw new ProjectBrainDomainError("SELF_REVIEW");
      if (bizSigner.role !== "sponsor_business_lead" || itSigner.role !== "client_it_data_owner") throw new ProjectBrainDomainError("DUAL_SIGNATURE_REQUIRED");

      const staged = this.stagedHandovers.get(`${scope.projectId}::${params.handoverId}`);
      if (staged) {
        if (staged.clientBusinessSignerUserId !== input.clientBusinessSignerUserId || staged.clientItSignerUserId !== input.clientItSignerUserId) {
          throw new ProjectBrainDomainError("DUAL_SIGNATURE_REQUIRED");
        }
        if (staged.handoverDigest !== input.handoverDigest || staged.clientBusinessSignedDigest !== input.handoverDigest ||
            staged.clientItSignedDigest !== input.handoverDigest || staged.blindDrillDigest !== input.blindDrillDigest) {
          throw new ProjectBrainDomainError("DIGEST_MISMATCH");
        }
      } else if (step091.deliverableArtifactId && step091.deliverableArtifactRev) {
        const art091 = currentState.artifactRevisionsByKey[`${step091.deliverableArtifactId}@${step091.deliverableArtifactRev}`];
        if (art091 && art091.contentDigest !== input.handoverDigest) throw new ProjectBrainDomainError("DIGEST_MISMATCH");
      }

      const revokedExternalSet = new Set<string>();
      for (const [key, g] of this.memberDirectory.entries()) {
        if (key.startsWith(`${scope.projectId}::`) && g.isExternalConsultant) revokedExternalSet.add(g.userId);
      }
      for (const a of Object.values(currentState.assignmentsByCode)) {
        if (isExternalConsultantBrainRole(a.ownerRole)) revokedExternalSet.add(a.ownerUserId);
        if (isExternalConsultantBrainRole(a.reviewerRole)) revokedExternalSet.add(a.reviewerUserId);
      }

      const exportedBlankTemplate = this.buildSanitizedTemplate(scope.projectId, scope.orgId, currentState, "joint_project_room");
      const now = scope.nowIso ?? new Date().toISOString();
      const handoverRecord: ProjectBrainHandoverCompletionRecord = {
        handoverId: params.handoverId, projectId: scope.projectId, brainStepCode: "09.3",
        handoverDigest: input.handoverDigest, blindDrillArtifactId: input.blindDrillArtifactId,
        blindDrillDigest: input.blindDrillDigest, clientBusinessSignerUserId: input.clientBusinessSignerUserId,
        clientItSignerUserId: input.clientItSignerUserId, consultantPrivilegesRevoked: true,
        revokedExternalUserIds: [...revokedExternalSet].sort(),
        transferredAssetIds: staged?.transferredAssetIds ?? Object.keys(currentState.artifactLatestRevById).sort(),
        assetNewOwnerUserId: staged?.assetNewOwnerUserId ?? input.clientBusinessSignerUserId,
        valueLedger: staged?.valueLedger ?? DEFAULT_VALUE_LEDGER, exportedBlankTemplate,
        resultingBoundary: "client_operations", completedAt: now,
      };

      const event: PB.ProjectBrainEventEnvelope = {
        id: newEventId(), projectId: scope.projectId, boardId: currentState.boardId, seq: currentState.latestSeq + 1,
        kind: "handover.completed", actorId: actor.userId, at: now, entityId: params.handoverId, rev: 1,
        payload: { handover: handoverRecord, clientItNaturalPersonId: itSigner.naturalPersonId },
        causationId: idempotencyKey, visibility: "client_operations", requiredGrantPurpose: "client_operation",
      };

      const nextState = await this.commitEvents(tx, currentState, [event]);
      const response = PB.operations.completeHandover.out.parse({
        handoverId: params.handoverId, projectId: scope.projectId, brainStepCode: "09.3",
        handoverDigest: input.handoverDigest, clientBusinessSignerUserId: input.clientBusinessSignerUserId,
        clientItSignerUserId: input.clientItSignerUserId, consultantPrivilegesRevoked: true,
        resultingBoundary: "client_operations", latestSeq: nextState.latestSeq, completedAt: now,
      });
      await tx.saveIdempotencyReceipt({ operationName: "completeHandover", idempotencyKey, actorId: actor.userId, payloadDigest, appliedSeq: nextState.latestSeq, responseBody: response });
      return response;
    });
  }

  async revokeEvidenceSource(scope: ProjectBrainRequestScope, input: {
    readonly idempotencyKey: string;
    readonly sourceKind: PB.ProjectBrainEvidenceSourceKind;
    readonly assetId: string;
    readonly reason: string;
  }): Promise<{ readonly revokedAssetId: string; readonly latestSeq: number; readonly transitionedStepCodes: PB.BrainStepCode[] }> {
    return this.repo.withLockedProjectBrain(scope, "write", async (tx) => {
      const currentState = await tx.loadStateAtSeq();
      if (!currentState.bootstrapped) throw new ProjectBrainDomainError("NOT_FOUND");
      const actor = this.resolveActorGrant(scope.projectId, scope.userId, currentState, scope.requestedRole);
      if (actor.role === "ai_assistant") throw new ProjectBrainDomainError("HUMAN_ONLY_AI_FORBIDDEN");

      const prevAccepted = new Set(currentState.selectedStepCodes.filter((c) => currentState.stepRunsByCode[c]?.state === "accepted"));
      const now = scope.nowIso ?? new Date().toISOString();
      const event: PB.ProjectBrainEventEnvelope = {
        id: newEventId(), projectId: scope.projectId, boardId: currentState.boardId, seq: currentState.latestSeq + 1,
        kind: "evidence.source_revoked", actorId: actor.userId, at: now, entityId: input.assetId, rev: 1,
        payload: { sourceKind: input.sourceKind, assetId: input.assetId, reason: input.reason },
        causationId: input.idempotencyKey, visibility: currentState.activeBoundary, requiredGrantPurpose: "joint_delivery",
      };
      const nextState = await this.commitEvents(tx, currentState, [event]);
      const transitionedStepCodes = nextState.selectedStepCodes.filter((c) => prevAccepted.has(c) && nextState.stepRunsByCode[c]?.state === "needs_review");
      return { revokedAssetId: input.assetId, latestSeq: nextState.latestSeq, transitionedStepCodes };
    });
  }

  async getHandoverRecord(scope: ProjectBrainRequestScope, handoverId: string): Promise<ProjectBrainHandoverCompletionRecord> {
    return this.repo.withLockedProjectBrain(scope, "read", async (tx) => {
      const state = await tx.loadStateAtSeq();
      const record = state.handoversById[handoverId];
      if (!record) throw new ProjectBrainDomainError("NOT_FOUND");
      return record;
    });
  }

  async exportBlankTemplate(scope: ProjectBrainRequestScope): Promise<PB.BlankMethodTemplate> {
    return this.repo.withLockedProjectBrain(scope, "read", async (tx) => {
      const state = await tx.loadStateAtSeq();
      if (!state.bootstrapped) throw new ProjectBrainDomainError("NOT_FOUND");
      return this.buildSanitizedTemplate(scope.projectId, scope.orgId, state, state.activeBoundary);
    });
  }

  private buildSanitizedTemplate(projectId: string, orgId: string, state: ProjectBrainSnapshotState, boundary: PB.CollaborationBoundary): PB.BlankMethodTemplate {
    return PB.exportBlankMethodTemplate({
      projectId, orgId, industryPackCode: state.industryPackCode, presetKey: state.presetKey,
      title: state.title, defaultBoundary: boundary, selectedStepCodes: state.selectedStepCodes,
      boardSheetCount: state.boardSheetCount, assignments: Object.values(state.assignmentsByCode),
      notes: Object.values(state.notesById), edges: Object.values(state.edgesById),
      comments: Object.values(state.commentsById), votes: state.votes,
      objections: Object.values(state.objectionsById), stepRuns: Object.values(state.stepRunsByCode),
    });
  }
}
