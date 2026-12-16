/**
 * Typed HTTP contract client and local 404/offline resilient engine for Project Brain v1.0.
 *
 * All contract schemas and domain rules derive directly from @repo/contracts/project-brain.
 * Authorization and governance errors (401, 403, 400, 409, 422, 429, 500, 503) are strictly
 * fail-closed and NEVER masked by the local fallback layer.
 */
import * as projectBrain from "@repo/contracts/project-brain";
import type { z } from "zod";
import { ApiError, apiRequest } from "./api-client";
import {
  DEFAULT_BRAIN_ACTOR,
  appendSnapshotEvent,
  applyBoardCommandsLocally,
  buildDefaultAssignments,
  clearLocalBrainStore,
  createInitialLocalBrainEnvelope,
  loadOrInitializeLocalBrainEnvelope,
  localBrainStorageKey,
  saveLocalBrainEnvelope,
  throwBrainApiError,
  type BrainActorContext,
  type LocalBlindTakeoverState,
  type LocalBrainAiOutput,
  type LocalBrainArtifactRecord,
  type LocalBrainStoreEnvelope,
  type LocalBrainSubmissionRecord,
  type LocalControlledReleaseState,
  type LocalEngagementMeta,
  type LocalRegisteredEvidence,
  type LocalValueLedgerState,
  type PickedCoCreationNote,
} from "./project-brain/local-brain-store";

export * from "./project-brain/local-brain-actions";

export {
  DEFAULT_BRAIN_ACTOR,
  buildDefaultAssignments,
  clearLocalBrainStore,
  loadOrInitializeLocalBrainEnvelope,
  localBrainStorageKey,
  saveLocalBrainEnvelope,
  type BrainActorContext,
  type LocalBlindTakeoverState,
  type LocalBrainAiOutput,
  type LocalBrainArtifactRecord,
  type LocalBrainStoreEnvelope,
  type LocalBrainSubmissionRecord,
  type LocalControlledReleaseState,
  type LocalEngagementMeta,
  type LocalRegisteredEvidence,
  type LocalValueLedgerState,
  type PickedCoCreationNote,
};

export type BootstrapEngagementInput = z.infer<typeof projectBrain.operations.bootstrapEngagement.in>;
export type BootstrapEngagementOut = z.infer<typeof projectBrain.operations.bootstrapEngagement.out>;
export type PublishPlanRevisionInput = z.infer<typeof projectBrain.operations.publishPlanRevision.in>;
export type PublishPlanRevisionOut = z.infer<typeof projectBrain.operations.publishPlanRevision.out>;
export type GetProjectBrainOut = z.infer<typeof projectBrain.operations.getBrain.out>;
export type ListProjectBrainEventsOut = z.infer<typeof projectBrain.operations.listEvents.out>;
export type ExecuteBoardCommandsInput = z.infer<typeof projectBrain.operations.executeBoardCommands.in>;
export type ExecuteBoardCommandsOut = z.infer<typeof projectBrain.operations.executeBoardCommands.out>;
export type CreateBrainAiRunInput = z.infer<typeof projectBrain.operations.createAiRun.in>;
export type CreateBrainAiRunOut = z.infer<typeof projectBrain.operations.createAiRun.out>;
export type CreateBrainArtifactInput = z.infer<typeof projectBrain.operations.createArtifact.in>;
export type CreateBrainArtifactOut = z.infer<typeof projectBrain.operations.createArtifact.out>;
export type SubmitBrainStepInput = z.infer<typeof projectBrain.operations.submitBrainStep.in>;
export type SubmitBrainStepOut = z.infer<typeof projectBrain.operations.submitBrainStep.out>;
export type DecideBrainSubmissionInput = z.infer<typeof projectBrain.operations.decideSubmission.in>;
export type DecideBrainSubmissionOut = z.infer<typeof projectBrain.operations.decideSubmission.out>;
export type ExecuteBrainReleaseInput = z.infer<typeof projectBrain.operations.executeRelease.in>;
export type ExecuteBrainReleaseOut = z.infer<typeof projectBrain.operations.executeRelease.out>;
export type CompleteBrainHandoverInput = z.infer<typeof projectBrain.operations.completeHandover.in>;
export type CompleteBrainHandoverOut = z.infer<typeof projectBrain.operations.completeHandover.out>;

function isFallbackEligibleError(err: unknown): boolean {
  if (err instanceof ApiError) {
    return err.status === 404;
  }
  return err instanceof TypeError;
}

export function validateStepPresetClosure(
  presetKeyOrCodes: z.infer<typeof projectBrain.MethodPlanPresetKey> | readonly z.infer<typeof projectBrain.BrainStepCode>[],
  assignments?: readonly projectBrain.MethodPlanAssignmentInput[],
): projectBrain.MethodPlanDagValidationResult {
  const codes =
    typeof presetKeyOrCodes === "string"
      ? projectBrain.METHOD_PLAN_PRESETS[presetKeyOrCodes].brainStepCodes
      : presetKeyOrCodes;
  return projectBrain.validateMethodPlanDag(codes, assignments);
}

/* ── 1. bootstrapEngagement ───────────────────────────────────────────────── */

export async function bootstrapEngagement(
  projectId: string,
  input: BootstrapEngagementInput,
  options?: { seedStarterNotes?: boolean; engagementMeta?: Partial<LocalEngagementMeta> },
): Promise<BootstrapEngagementOut> {
  const presetCodes = projectBrain.METHOD_PLAN_PRESETS[input.presetKey].brainStepCodes;
  const dagCheck = projectBrain.validateMethodPlanDag(presetCodes, input.initialAssignments);
  if (!dagCheck.valid && dagCheck.primaryErrorCode) {
    throwBrainApiError(dagCheck.primaryErrorCode === "SELF_REVIEW" ? 403 : 400, dagCheck.primaryErrorCode);
  }

  try {
    return await apiRequest<BootstrapEngagementOut>(
      projectBrain.operations.bootstrapEngagement.path.replace(":projectId", encodeURIComponent(projectId)),
      {
        method: "POST",
        body: {
          idempotencyKey: input.idempotencyKey,
          industryPackCode: input.industryPackCode,
          presetKey: input.presetKey,
          title: input.title,
          defaultBoundary: input.defaultBoundary,
          initialAssignments: input.initialAssignments,
        },
      },
    );
  } catch (err) {
    if (!isFallbackEligibleError(err)) throw err;
    const fresh = createInitialLocalBrainEnvelope(projectId, {
      industryPackCode: input.industryPackCode,
      presetKey: input.presetKey,
      title: input.title,
      defaultBoundary: input.defaultBoundary,
      initialAssignments: input.initialAssignments,
      seedStarterNotes: options?.seedStarterNotes ?? false,
      engagementMeta: options?.engagementMeta,
    });
    saveLocalBrainEnvelope(projectId, fresh);
    return {
      projectId,
      boardId: fresh.current.boardId,
      planRev: fresh.current.planRev,
      presetKey: input.presetKey,
      selectedStepCodes: [...fresh.current.selectedStepCodes],
      latestSeq: fresh.current.latestSeq,
      bootstrappedAt: new Date().toISOString(),
    };
  }
}

/* ── 2. publishPlanRevision ───────────────────────────────────────────────── */

export async function publishPlanRevision(
  projectId: string,
  planRev: number,
  input: PublishPlanRevisionInput,
  actor: BrainActorContext = DEFAULT_BRAIN_ACTOR,
): Promise<PublishPlanRevisionOut> {
  const dagCheck = projectBrain.validateMethodPlanDag(input.selectedStepCodes, input.assignments);
  if (!dagCheck.valid && dagCheck.primaryErrorCode) {
    throwBrainApiError(dagCheck.primaryErrorCode === "SELF_REVIEW" ? 403 : 400, dagCheck.primaryErrorCode);
  }

  try {
    return await apiRequest<PublishPlanRevisionOut>(
      projectBrain.operations.publishPlanRevision.path
        .replace(":projectId", encodeURIComponent(projectId))
        .replace(":planRev", encodeURIComponent(String(planRev))),
      {
        method: "POST",
        body: {
          idempotencyKey: input.idempotencyKey,
          expectedPrevPlanRev: input.expectedPrevPlanRev,
          presetKey: input.presetKey,
          selectedStepCodes: input.selectedStepCodes,
          assignments: input.assignments,
          changeReason: input.changeReason,
        },
      },
    );
  } catch (err) {
    if (!isFallbackEligibleError(err)) throw err;
    const env = loadOrInitializeLocalBrainEnvelope(projectId);
    const nextPlanRev = env.current.planRev + 1;
    const nowIso = new Date().toISOString();
    const res = appendSnapshotEvent(
      env,
      {
        ...env.current,
        planRev: nextPlanRev,
        presetKey: input.presetKey,
        selectedStepCodes: [...input.selectedStepCodes],
        assignments: [...input.assignments],
      },
      { kind: "plan.published", actorId: actor.userId, entityId: projectId, rev: nextPlanRev, payload: { changeReason: input.changeReason } },
    );
    saveLocalBrainEnvelope(projectId, res.envelope);
    return {
      projectId,
      planRev: nextPlanRev,
      selectedStepCodes: [...input.selectedStepCodes],
      latestSeq: res.envelope.current.latestSeq,
      publishedBy: actor.userId,
      publishedAt: nowIso,
    };
  }
}

/* ── 3. getProjectBrainSnapshot (getBrain) ────────────────────────────────── */

export async function getProjectBrainSnapshot(
  projectId: string,
  query?: {
    atSeq?: number;
    asOfSeq?: number;
    focus?: z.infer<typeof projectBrain.BrainFocusTarget>;
    cursor?: string;
  },
): Promise<GetProjectBrainOut> {
  const requestedSeq = query?.atSeq ?? query?.asOfSeq;
  try {
    return await apiRequest<GetProjectBrainOut>(
      projectBrain.operations.getBrain.path.replace(":projectId", encodeURIComponent(projectId)),
      {
        method: "GET",
        query: {
          atSeq: requestedSeq !== undefined ? String(requestedSeq) : undefined,
          focus: query?.focus,
          cursor: query?.cursor,
        },
      },
    );
  } catch (err) {
    if (!isFallbackEligibleError(err)) throw err;
    const env = loadOrInitializeLocalBrainEnvelope(projectId);
    if (requestedSeq === undefined || requestedSeq >= env.current.latestSeq) {
      return env.current;
    }
    const exact = env.historyBySeq[String(requestedSeq)];
    if (exact) return exact;
    const availableSeqs = Object.keys(env.historyBySeq)
      .map((k) => Number(k))
      .filter((n) => Number.isFinite(n) && n <= requestedSeq)
      .sort((a, b) => b - a);
    if (availableSeqs.length > 0) {
      return env.historyBySeq[String(availableSeqs[0]!)]!;
    }
    return env.current;
  }
}

export const getBrain = getProjectBrainSnapshot;

/* ── 4. listProjectBrainEvents (listEvents) ───────────────────────────────── */

export async function listProjectBrainEvents(
  projectId: string,
  query?: { afterSeq?: number; limit?: number },
): Promise<ListProjectBrainEventsOut> {
  try {
    return await apiRequest<ListProjectBrainEventsOut>(
      projectBrain.operations.listEvents.path.replace(":projectId", encodeURIComponent(projectId)),
      {
        method: "GET",
        query: {
          afterSeq: query?.afterSeq !== undefined ? String(query.afterSeq) : undefined,
          limit: query?.limit !== undefined ? String(query.limit) : undefined,
        },
      },
    );
  } catch (err) {
    if (!isFallbackEligibleError(err)) throw err;
    const env = loadOrInitializeLocalBrainEnvelope(projectId);
    const afterSeq = query?.afterSeq ?? 0;
    const limit = query?.limit ?? 100;
    const filtered = env.events.filter((e) => e.seq > afterSeq);
    return {
      items: filtered.slice(0, limit),
      latestSeq: env.current.latestSeq,
      hasMore: filtered.length > limit,
    };
  }
}

export const listEvents = listProjectBrainEvents;

/* ── 5. executeBoardCommand / executeBoardCommands ────────────────────────── */

export async function executeBoardCommand(
  projectId: string,
  boardId: string,
  input: z.infer<typeof projectBrain.BoardCommand> | ExecuteBoardCommandsInput,
  actor: BrainActorContext = DEFAULT_BRAIN_ACTOR,
): Promise<ExecuteBoardCommandsOut> {
  const isBatch = "commands" in input;
  const envBefore = loadOrInitializeLocalBrainEnvelope(projectId);
  const commands = isBatch ? input.commands : [input];
  const baseSeq = isBatch ? input.baseSeq : envBefore.current.latestSeq;
  const idempotencyKey = isBatch ? input.idempotencyKey : `cmd-${projectId}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  try {
    return await apiRequest<ExecuteBoardCommandsOut>(
      projectBrain.operations.executeBoardCommands.path
        .replace(":projectId", encodeURIComponent(projectId))
        .replace(":boardId", encodeURIComponent(boardId)),
      {
        method: "POST",
        body: {
          idempotencyKey,
          baseSeq,
          commands,
        },
      },
    );
  } catch (err) {
    if (!isFallbackEligibleError(err)) throw err;
    return applyBoardCommandsLocally(projectId, boardId, commands, actor);
  }
}

export const executeBoardCommands = executeBoardCommand;

/* ── 6. runConstrainedBrainAi (createAiRun) ───────────────────────────────── */

export async function runConstrainedBrainAi(
  projectId: string,
  input: CreateBrainAiRunInput,
  actor: BrainActorContext = DEFAULT_BRAIN_ACTOR,
): Promise<CreateBrainAiRunOut & { localOutput?: LocalBrainAiOutput }> {
  const aiGate = projectBrain.assertAiPermittedForBrainStep(input.brainStepCode);
  if (!aiGate.ok) {
    throwBrainApiError(403, "HUMAN_ONLY_AI_FORBIDDEN");
  }

  try {
    return await apiRequest<CreateBrainAiRunOut>(
      projectBrain.operations.createAiRun.path.replace(":projectId", encodeURIComponent(projectId)),
      {
        method: "POST",
        body: {
          idempotencyKey: input.idempotencyKey,
          brainStepCode: input.brainStepCode,
          boardId: input.boardId,
          mode: input.mode,
          scope: input.scope,
          pickedNoteIds: input.pickedNoteIds,
          pickedEvidenceRefs: input.pickedEvidenceRefs,
          instruction: input.instruction,
          boundary: input.boundary,
        },
      },
    );
  } catch (err) {
    if (!isFallbackEligibleError(err)) throw err;
    const env = loadOrInitializeLocalBrainEnvelope(projectId);
    const activeNotes = env.current.notes.filter((n) => n.archivedAt === null);
    const scopedNotes =
      input.scope === "picked_only"
        ? activeNotes.filter((n) => input.pickedNoteIds.includes(n.id))
        : activeNotes;
    if (input.scope === "picked_only" && scopedNotes.length === 0) {
      throwBrainApiError(400, "MISSING_EVIDENCE");
    }
    const citedNoteIds = scopedNotes.slice(0, 4).map((n) => n.id);
    const citedEvidenceIds = env.evidenceRegistry
      .filter((ev) => ev.ref.revokedAt === null)
      .slice(0, 2)
      .map((ev) => ev.ref.assetId);
    const nowIso = new Date().toISOString();
    const aiRunId = `airun-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const scopeSummaryZh = input.scope === "picked_only" ? `仅限已拾取 ${scopedNotes.length} 张便签` : `全画布 ${scopedNotes.length} 张可见便签`;
    const scopeSummaryEn = input.scope === "picked_only" ? `${scopedNotes.length} picked sticky note(s) only` : `${scopedNotes.length} full-canvas note(s)`;
    const titlesPreview = scopedNotes.slice(0, 3).map((n) => `[${n.title} rev#${n.rev}]`).join("；");

    const localOutput: LocalBrainAiOutput = {
      aiRunId,
      brainStepCode: input.brainStepCode,
      mode: input.mode,
      scope: input.scope,
      instruction: input.instruction,
      answerZh: `【步骤 ${input.brainStepCode} · ${scopeSummaryZh} · 内部草稿】基于溯源材料 ${titlesPreview || "当前项目证据"} 的受限综合分析：针对「${input.instruction}」，建议锁定双证据并列核验与副手回拨兜底，人工复核确认前不直接外发。`,
      answerEn: `[Step ${input.brainStepCode} · ${scopeSummaryEn} · Private Draft] Grounded synthesis across ${titlesPreview || "authorized evidence"} for "${input.instruction}": enforce dual-citation verification and deputy callback fallback prior to any human sign-off.`,
      citedNoteIds,
      citedEvidenceIds,
      createdAt: nowIso,
    };

    const res = appendSnapshotEvent(
      { ...env, aiOutputs: [localOutput, ...env.aiOutputs] },
      env.current,
      { kind: "ai_run.created", actorId: actor.userId, entityId: aiRunId, payload: { brainStepCode: input.brainStepCode, scope: input.scope } },
    );
    saveLocalBrainEnvelope(projectId, res.envelope);

    return {
      aiRunId,
      projectId,
      brainStepCode: input.brainStepCode,
      mode: input.mode,
      scope: input.scope,
      draftVisibility: "private_draft",
      latestSeq: res.envelope.current.latestSeq,
      createdAt: nowIso,
      localOutput,
    };
  }
}

export const createAiRun = runConstrainedBrainAi;

/* ── 7. createBrainArtifact (createArtifact) ──────────────────────────────── */

export async function createBrainArtifact(
  projectId: string,
  input: CreateBrainArtifactInput,
  actor: BrainActorContext = DEFAULT_BRAIN_ACTOR,
): Promise<CreateBrainArtifactOut> {
  if (input.evidenceRefs.length === 0 || input.evidenceRefs.some((r) => r.revokedAt !== null)) {
    throwBrainApiError(400, "MISSING_EVIDENCE");
  }
  try {
    return await apiRequest<CreateBrainArtifactOut>(
      projectBrain.operations.createArtifact.path.replace(":projectId", encodeURIComponent(projectId)),
      {
        method: "POST",
        body: {
          idempotencyKey: input.idempotencyKey,
          brainStepCode: input.brainStepCode,
          title: input.title,
          format: input.format,
          contentMarkdown: input.contentMarkdown,
          contentDigest: input.contentDigest,
          evidenceRefs: input.evidenceRefs,
          sourceNoteIds: input.sourceNoteIds,
          visibility: input.visibility,
        },
      },
    );
  } catch (err) {
    if (!isFallbackEligibleError(err)) throw err;
    const env = loadOrInitializeLocalBrainEnvelope(projectId);
    const nowIso = new Date().toISOString();
    const existingForStep = env.artifacts.filter((a) => a.brainStepCode === input.brainStepCode);
    const artifactRev = existingForStep.length + 1;
    const artifactId = `art-${input.brainStepCode.replace(".", "-")}-r${artifactRev}`;
    const record: LocalBrainArtifactRecord = {
      artifactId,
      artifactRev,
      brainStepCode: input.brainStepCode,
      title: input.title,
      format: input.format,
      contentMarkdown: input.contentMarkdown,
      contentDigest: input.contentDigest,
      evidenceRefs: [...input.evidenceRefs],
      sourceNoteIds: [...input.sourceNoteIds],
      visibility: input.visibility,
      needsReview: false,
      createdAt: nowIso,
    };
    const nextStepRuns = env.current.stepRuns.map((s) =>
      s.brainStepCode === input.brainStepCode
        ? {
            ...s,
            state: s.state === "ready" || s.state === "returned" || s.state === "needs_review" ? ("drafting" as const) : s.state,
            attempt: Math.max(1, s.attempt),
            deliverableArtifactId: artifactId,
            deliverableArtifactRev: artifactRev,
            evidenceRefs: [...input.evidenceRefs],
            updatedAt: nowIso,
          }
        : s,
    );
    const res = appendSnapshotEvent(
      { ...env, artifacts: [record, ...env.artifacts] },
      { ...env.current, stepRuns: nextStepRuns },
      { kind: "artifact.created", actorId: actor.userId, entityId: artifactId, rev: artifactRev },
    );
    saveLocalBrainEnvelope(projectId, res.envelope);
    return {
      artifactId,
      artifactRev,
      brainStepCode: input.brainStepCode,
      contentDigest: input.contentDigest,
      latestSeq: res.envelope.current.latestSeq,
      createdAt: nowIso,
    };
  }
}

export const createArtifact = createBrainArtifact;

/* ── 8. submitStepForReview (submitBrainStep) ─────────────────────────────── */

export async function submitStepForReview(
  projectId: string,
  brainStepCode: z.infer<typeof projectBrain.BrainStepCode>,
  input: SubmitBrainStepInput,
  actor: BrainActorContext = DEFAULT_BRAIN_ACTOR,
): Promise<SubmitBrainStepOut> {
  if (actor.role === "ai_assistant") {
    throwBrainApiError(403, "HUMAN_ONLY_AI_FORBIDDEN");
  }
  if (input.evidenceRefs.length === 0 || input.evidenceRefs.some((r) => r.revokedAt !== null)) {
    throwBrainApiError(400, "MISSING_EVIDENCE");
  }
  try {
    return await apiRequest<SubmitBrainStepOut>(
      projectBrain.operations.submitBrainStep.path
        .replace(":projectId", encodeURIComponent(projectId))
        .replace(":brainStepCode", encodeURIComponent(brainStepCode)),
      {
        method: "POST",
        body: {
          idempotencyKey: input.idempotencyKey,
          expectedAttempt: input.expectedAttempt,
          deliverableArtifactId: input.deliverableArtifactId,
          deliverableArtifactRev: input.deliverableArtifactRev,
          deliverableDigest: input.deliverableDigest,
          evidenceRefs: input.evidenceRefs,
          submissionNote: input.submissionNote,
        },
      },
    );
  } catch (err) {
    if (!isFallbackEligibleError(err)) throw err;
    const env = loadOrInitializeLocalBrainEnvelope(projectId);
    const stepRun = env.current.stepRuns.find((s) => s.brainStepCode === brainStepCode);
    if (!stepRun) throwBrainApiError(404, "NOT_FOUND");
    if (stepRun.openBlockingObjectionCount > 0) {
      throwBrainApiError(409, "BLOCKING_OBJECTION_OPEN");
    }

    const nowIso = new Date().toISOString();
    const attempt = Math.max(1, stepRun.attempt === 0 ? 1 : stepRun.attempt);
    const submissionId = `sub-${brainStepCode.replace(".", "-")}-a${attempt}-${Date.now().toString(36)}`;
    const submission: LocalBrainSubmissionRecord = {
      submissionId,
      brainStepCode,
      attempt,
      submitterUserId: actor.userId,
      submitterNaturalPersonId: actor.naturalPersonId,
      deliverableArtifactId: input.deliverableArtifactId,
      deliverableArtifactRev: input.deliverableArtifactRev,
      deliverableDigest: input.deliverableDigest,
      submissionNote: input.submissionNote,
      status: "submitted",
      submittedAt: nowIso,
      reviewerNaturalPersonId: null,
      rationale: null,
      decidedAt: null,
    };

    const nextStepRuns = env.current.stepRuns.map((s) =>
      s.brainStepCode === brainStepCode
        ? {
            ...s,
            state: "submitted" as const,
            attempt,
            submitterNaturalPersonId: actor.naturalPersonId,
            latestSubmissionId: submissionId,
            deliverableArtifactId: input.deliverableArtifactId,
            deliverableArtifactRev: input.deliverableArtifactRev,
            evidenceRefs: [...input.evidenceRefs],
            updatedAt: nowIso,
          }
        : s,
    );

    const res = appendSnapshotEvent(
      { ...env, submissions: [submission, ...env.submissions] },
      { ...env.current, stepRuns: nextStepRuns },
      { kind: "brain_step.submitted", actorId: actor.userId, entityId: submissionId, rev: attempt },
    );
    saveLocalBrainEnvelope(projectId, res.envelope);

    return {
      submissionId,
      projectId,
      brainStepCode,
      state: "submitted",
      attempt,
      submitterNaturalPersonId: actor.naturalPersonId,
      latestSeq: res.envelope.current.latestSeq,
      submittedAt: nowIso,
    };
  }
}

export const submitBrainStep = submitStepForReview;

/* ── 9. decideSubmission ──────────────────────────────────────────────────── */

export async function decideSubmission(
  projectId: string,
  submissionId: string,
  input: DecideBrainSubmissionInput,
  actor: BrainActorContext = DEFAULT_BRAIN_ACTOR,
): Promise<DecideBrainSubmissionOut> {
  if (actor.role === "ai_assistant") {
    throwBrainApiError(403, "HUMAN_ONLY_AI_FORBIDDEN");
  }
  try {
    return await apiRequest<DecideBrainSubmissionOut>(
      projectBrain.operations.decideSubmission.path
        .replace(":projectId", encodeURIComponent(projectId))
        .replace(":submissionId", encodeURIComponent(submissionId)),
      {
        method: "POST",
        body: {
          idempotencyKey: input.idempotencyKey,
          decision: input.decision,
          deliverableDigest: input.deliverableDigest,
          rationale: input.rationale,
        },
      },
    );
  } catch (err) {
    if (!isFallbackEligibleError(err)) throw err;
    const env = loadOrInitializeLocalBrainEnvelope(projectId);
    const sub = env.submissions.find((s) => s.submissionId === submissionId);
    if (!sub) throwBrainApiError(404, "NOT_FOUND");
    if (sub.deliverableDigest !== input.deliverableDigest) {
      throwBrainApiError(409, "DIGEST_MISMATCH");
    }
    const reviewCheck = projectBrain.assertNaturalPersonIndependentReview(
      sub.submitterNaturalPersonId,
      actor.naturalPersonId,
    );
    if (!reviewCheck.ok) {
      throwBrainApiError(403, "SELF_REVIEW");
    }
    const stepRun = env.current.stepRuns.find((s) => s.brainStepCode === sub.brainStepCode);
    if (!stepRun) throwBrainApiError(404, "NOT_FOUND");
    if (input.decision === "accept" && stepRun.openBlockingObjectionCount > 0) {
      throwBrainApiError(409, "BLOCKING_OBJECTION_OPEN");
    }

    const nowIso = new Date().toISOString();
    const resultingState = input.decision === "accept" ? ("accepted" as const) : ("returned" as const);
    const updatedRuns = env.current.stepRuns.map((s) =>
      s.brainStepCode === sub.brainStepCode
        ? {
            ...s,
            state: resultingState,
            acceptedByNaturalPersonId: input.decision === "accept" ? actor.naturalPersonId : null,
            updatedAt: nowIso,
          }
        : s,
    );
    const acceptedSet = new Set(updatedRuns.filter((s) => s.state === "accepted").map((s) => s.brainStepCode));
    const unlockedRuns = updatedRuns.map((s) => {
      if (s.state !== "blocked") return s;
      const upstream = projectBrain.getDirectUpstreamStepCodes(s.brainStepCode);
      if (upstream.every((u) => acceptedSet.has(u))) {
        return { ...s, state: "ready" as const, updatedAt: nowIso };
      }
      return s;
    });

    const nextSubmissions = env.submissions.map((s) =>
      s.submissionId === submissionId
        ? {
            ...s,
            status: resultingState,
            reviewerNaturalPersonId: actor.naturalPersonId,
            rationale: input.rationale,
            decidedAt: nowIso,
          }
        : s,
    );

    const res = appendSnapshotEvent(
      { ...env, submissions: nextSubmissions },
      { ...env.current, stepRuns: unlockedRuns },
      { kind: "brain_step.decided", actorId: actor.userId, entityId: submissionId, rev: sub.attempt },
    );
    saveLocalBrainEnvelope(projectId, res.envelope);

    return {
      submissionId,
      projectId,
      brainStepCode: sub.brainStepCode,
      decision: input.decision,
      resultingState,
      attempt: sub.attempt,
      reviewerNaturalPersonId: actor.naturalPersonId,
      latestSeq: res.envelope.current.latestSeq,
      decidedAt: nowIso,
    };
  }
}

/* ── 10. executeControlledRelease (executeRelease) ────────────────────────── */

export async function executeControlledRelease(
  projectId: string,
  releaseId: string,
  input: ExecuteBrainReleaseInput,
  actor: BrainActorContext = DEFAULT_BRAIN_ACTOR,
): Promise<ExecuteBrainReleaseOut> {
  if (input.businessSignoffUserId.trim() === input.itSignoffUserId.trim()) {
    throwBrainApiError(403, "DUAL_SIGNATURE_REQUIRED");
  }
  try {
    return await apiRequest<ExecuteBrainReleaseOut>(
      projectBrain.operations.executeRelease.path
        .replace(":projectId", encodeURIComponent(projectId))
        .replace(":releaseId", encodeURIComponent(releaseId)),
      {
        method: "POST",
        body: {
          idempotencyKey: input.idempotencyKey,
          packetDigest: input.packetDigest,
          businessSignoffUserId: input.businessSignoffUserId,
          itSignoffUserId: input.itSignoffUserId,
          rollbackPlanRef: input.rollbackPlanRef,
          firstWaveSampleLimit: input.firstWaveSampleLimit,
        },
      },
    );
  } catch (err) {
    if (!isFallbackEligibleError(err)) throw err;
    const env = loadOrInitializeLocalBrainEnvelope(projectId);
    if (input.packetDigest !== env.releaseState.packetDigest) {
      throwBrainApiError(409, "DIGEST_MISMATCH");
    }
    if (env.current.blockingObjections.some((o) => o.status !== "resolved")) {
      throwBrainApiError(409, "BLOCKING_OBJECTION_OPEN");
    }
    const nowIso = new Date().toISOString();
    const nextReleaseState: LocalControlledReleaseState = {
      ...env.releaseState,
      releaseId,
      businessSignoffUserId: input.businessSignoffUserId,
      businessSignerNaturalPersonId: `np-${input.businessSignoffUserId}`,
      itSignoffUserId: input.itSignoffUserId,
      itSignerNaturalPersonId: `np-${input.itSignoffUserId}`,
      rollbackPlanRef: input.rollbackPlanRef,
      firstWaveSampleLimit: input.firstWaveSampleLimit,
      executedAt: nowIso,
    };
    const nextStepRuns = env.current.stepRuns.map((s) =>
      s.brainStepCode === "08.3" ? { ...s, state: "accepted" as const, updatedAt: nowIso } : s,
    );
    const res = appendSnapshotEvent(
      { ...env, releaseState: nextReleaseState },
      { ...env.current, stepRuns: nextStepRuns },
      { kind: "release.executed", actorId: actor.userId, entityId: releaseId },
    );
    saveLocalBrainEnvelope(projectId, res.envelope);
    return {
      releaseId,
      projectId,
      brainStepCode: "08.3",
      packetDigest: input.packetDigest,
      businessSignoffUserId: input.businessSignoffUserId,
      itSignoffUserId: input.itSignoffUserId,
      state: "accepted",
      latestSeq: res.envelope.current.latestSeq,
      executedAt: nowIso,
    };
  }
}

export const executeRelease = executeControlledRelease;

/* ── 11. completeHandoverDrill (completeHandover) ─────────────────────────── */

export async function completeHandoverDrill(
  projectId: string,
  handoverId: string,
  input: CompleteBrainHandoverInput,
  actor: BrainActorContext = DEFAULT_BRAIN_ACTOR,
): Promise<CompleteBrainHandoverOut> {
  if (actor.role === "ai_assistant") {
    throwBrainApiError(403, "HUMAN_ONLY_AI_FORBIDDEN");
  }
  if (input.clientBusinessSignerUserId.trim() === input.clientItSignerUserId.trim()) {
    throwBrainApiError(403, "DUAL_SIGNATURE_REQUIRED");
  }
  try {
    return await apiRequest<CompleteBrainHandoverOut>(
      projectBrain.operations.completeHandover.path
        .replace(":projectId", encodeURIComponent(projectId))
        .replace(":handoverId", encodeURIComponent(handoverId)),
      {
        method: "POST",
        body: {
          idempotencyKey: input.idempotencyKey,
          handoverDigest: input.handoverDigest,
          blindDrillArtifactId: input.blindDrillArtifactId,
          blindDrillDigest: input.blindDrillDigest,
          clientBusinessSignerUserId: input.clientBusinessSignerUserId,
          clientItSignerUserId: input.clientItSignerUserId,
          revokeConsultantPrivileges: input.revokeConsultantPrivileges,
        },
      },
    );
  } catch (err) {
    if (!isFallbackEligibleError(err)) throw err;
    const env = loadOrInitializeLocalBrainEnvelope(projectId);
    const drill = env.handoverState;
    if (drill.hintsProvided > 0 || drill.routinePassedCount < 3 || drill.exceptionPassedCount < 3) {
      throwBrainApiError(409, "BLIND_DRILL_INCOMPLETE");
    }
    if (input.handoverDigest !== drill.handoverDigest || input.blindDrillDigest !== drill.blindDrillDigest) {
      throwBrainApiError(409, "DIGEST_MISMATCH");
    }
    const nowIso = new Date().toISOString();
    const nextHandover: LocalBlindTakeoverState = {
      ...drill,
      handoverId,
      clientBusinessSignerUserId: input.clientBusinessSignerUserId,
      clientItSignerUserId: input.clientItSignerUserId,
      completedAt: nowIso,
    };
    const nextStepRuns = env.current.stepRuns.map((s) =>
      s.brainStepCode === "09.2" || s.brainStepCode === "09.3"
        ? { ...s, state: "accepted" as const, updatedAt: nowIso }
        : s,
    );
    const res = appendSnapshotEvent(
      { ...env, handoverState: nextHandover },
      { ...env.current, activeBoundary: "client_operations", stepRuns: nextStepRuns },
      { kind: "handover.completed", actorId: actor.userId, entityId: handoverId },
    );
    saveLocalBrainEnvelope(projectId, res.envelope);
    return {
      handoverId,
      projectId,
      brainStepCode: "09.3",
      handoverDigest: input.handoverDigest,
      clientBusinessSignerUserId: input.clientBusinessSignerUserId,
      clientItSignerUserId: input.clientItSignerUserId,
      consultantPrivilegesRevoked: true,
      resultingBoundary: "client_operations",
      latestSeq: res.envelope.current.latestSeq,
      completedAt: nowIso,
    };
  }
}

export const completeHandover = completeHandoverDrill;

/* ── 12. exportBlankTemplate (Zero-Leakage Sanitizer AT-16) ───────────────── */

export async function exportBlankTemplate(
  projectId: string,
  fallbackSource?: projectBrain.ExportableProjectBrainSource,
): Promise<z.infer<typeof projectBrain.BlankMethodTemplate>> {
  try {
    return await apiRequest<z.infer<typeof projectBrain.BlankMethodTemplate>>(
      `/projects/${encodeURIComponent(projectId)}/brain/template-export`,
      { method: "GET" },
    );
  } catch (err) {
    if (!isFallbackEligibleError(err)) throw err;
    if (fallbackSource) {
      return projectBrain.exportBlankMethodTemplate(fallbackSource);
    }
    const env = loadOrInitializeLocalBrainEnvelope(projectId);
    return projectBrain.exportBlankMethodTemplate({
      projectId: env.current.projectId,
      industryPackCode: env.current.industryPackCode,
      presetKey: env.current.presetKey,
      title: {
        zh: `${env.current.industryPackCode} 空白咨询方法模板`,
        en: `${env.current.industryPackCode} Blank Consulting Method Template`,
      },
      defaultBoundary: env.current.activeBoundary,
      selectedStepCodes: env.current.selectedStepCodes,
      assignments: env.current.assignments,
      notes: env.current.notes,
      edges: env.current.edges,
      comments: env.current.comments,
      votes: env.current.votes,
      objections: env.current.blockingObjections,
      stepRuns: env.current.stepRuns,
      events: env.events,
    });
  }
}


