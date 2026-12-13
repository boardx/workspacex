/**
 * UC-P7 `advanceAgendaSegment` -- advance / closeEarly / skip / merge: four transitions share one
 * use case (`usecases.md` UC-P7, contract `packages/contracts/src/project.ts` `advanceAgendaSegment`).
 *
 * ## Closed-set permission check: one check for all four actions, not four separate checks
 *
 * All four action verbs map to **one** permission action `agendaSegment.advance` -- `usecases.md`
 * states verbatim "action verbs belong to the **implemented closed set**", and I-P10 / I-P12
 * require referencing `project-role-matrix.ts` rather than branching separately. ⇒ This use case
 * calls `authorize()` once: `facilitator` passes, `groupLead`/`member`/`observer` all get
 * `PROJECT_ROLE_INSUFFICIENT`, and no role gets `NO_PROJECT_ROLE` -- all four actions share one
 * check instead of checking role first and then checking each action.
 *
 * ⚠ **The action literal is now `agendaSegment.advance`, no longer the old `stage`-prefixed verb.**
 *   `project-role-matrix.ts` previously declared only the old prefix (one of F121's deprecated
 *   names; see `scripts/lib/naming-single-source-patterns.mjs`, not spelled out here to avoid
 *   tripping its own gate). **F121** (PR #150, merged to main) delivered the rename alignment and
 *   updated the matrix literal to `agendaSegment.advance`. This file **must reference the literal
 *   that actually exists in the matrix** -- keeping the old prefix would make `roleAllows()` look
 *   up a non-existent action and reject all four roles (even `facilitator`), the exact inverse of
 *   the earlier "premature alignment introduces a bug" rule: lagging behind now introduces one too.
 *
 * ## `SEGMENT_ALREADY_ACTIVE` is produced by the database; this use case only translates it
 *
 * `usecases.md` verbatim: "produced by the partial unique index (created in F118); this feature
 * only translates it into a failure code without re-checking in the application layer". ⇒ We do
 * **not** pre-`SELECT` whether an `active` segment already exists before activating the next --
 * that would be a concurrent check-then-write race (same discipline as `createProject` idempotency).
 * The repository's `advance()` attempts to activate the next segment directly; `23505` bubbles up
 * here and is translated to `SEGMENT_ALREADY_ACTIVE`.
 *
 * ## `revokedTemporaryGrants` -- F127 wires it from constant 0 to real revocations
 *
 * Contract `advanceAgendaSegment.out.revokedTemporaryGrants` requires this field to be the
 * **assertable carrier** of the signed-off "four-way invalidation" side effect. F05 delivered the
 * decision logic (`checkTemporaryGrantAccess` revoking on first read observation) but intentionally
 * omitted storage and wiring here -- that was F127's deliverable (`temporary-grant-ports.ts`
 * header: "would overreach into F127's deliverables").
 * This feature (F127) wires `PgTemporaryGrantRepository` (`temporary_grants` table, migration
 * `20260801200000_f127_temporary_grants_table.sql`): after the state transition succeeds --
 * **all four transitions land in a terminal state** (`advance`/`closeEarly`/`merge` → `closed`,
 * `skip` → `skipped`; the entry `isTerminalState` check already ensures the prior state was
 * `pending`/`active`, so post-transition is always terminal without branching per action) -- we
 * find all active temporary grants still attached to **this** segment, call `markRevoked` on each
 * with an audit event, and return the real count.
 *
 * ⚠ Does not touch other segments: only rows matched by `findActiveBySegment(orgId, workshopId, segmentId)`
 *   are revoked -- temporary grants on other (still open) segments in the same workshop remain
 *   unaffected, as asserted by `temp-grant-active-while-segment-open.test.ts`.
 *
 * ⚠ Shares the same `markRevoked` with `checkTemporaryGrantAccess`: it is idempotent (`orgId` +
 *   `id` with `revoked_at IS NULL`), so whichever path arrives first never double-counts or
 *   double-audits (see `markRevoked` docs in `temporary-grant-ports.ts`).
 */
import { authorize, type AuthorizeDeps } from "../identity/authorize";
import type { OrgId } from "../../domain/org-id";
import {
  isTerminalState,
  requiresMergeTarget,
  targetStateFor,
  type AgendaSegmentAdvanceAction,
} from "../../domain/project/advance-segment-outcomes";
import type { ProvenanceWriter } from "../provenance/ports";
import type { TemporaryGrantRepository } from "../identity/temporary-grant-ports";
import { AgendaSegmentNotFoundError, MergeTargetRequiredError } from "./advance-agenda-segment-errors";
import { ProjectError } from "./errors";
import type { AdvanceAgendaSegmentResult, AgendaSegmentRepository } from "./ports";

/** See file header section on `agendaSegment.advance`. References the matrix; does not invent a new constant value. */
export const ADVANCE_AGENDA_SEGMENT_ACTION = "agendaSegment.advance" as const;

export interface AdvanceAgendaSegmentDeps {
  readonly auth: AuthorizeDeps;
  readonly segments: AgendaSegmentRepository;
  readonly provenance: ProvenanceWriter;
  /** F127: repository for temporary grants proactively revoked on this state transition -- see file header `revokedTemporaryGrants`. */
  readonly grants: TemporaryGrantRepository;
  /** F127: source of revocation timestamps, matching the `clock` dependency in `check-temporary-grant-access.ts`. */
  readonly clock: { now(): string };
}

export interface AdvanceAgendaSegmentInput {
  readonly userId: string;
  readonly orgId: OrgId;
  readonly workshopId: string;
  readonly segmentId: string;
  readonly action: AgendaSegmentAdvanceAction;
  readonly mergeIntoSegmentId: string | null;
}

export interface AdvanceAgendaSegmentOutput {
  readonly segment: AdvanceAgendaSegmentResult["segment"];
  readonly revokedTemporaryGrants: number;
  readonly provenanceEventId: string;
}

export async function advanceAgendaSegment(
  deps: AdvanceAgendaSegmentDeps,
  input: AdvanceAgendaSegmentInput,
): Promise<AdvanceAgendaSegmentOutput> {
  const { userId, orgId, workshopId, segmentId, action, mergeIntoSegmentId } = input;

  // Permission check precedes existence check -- same rationale as `bindToProjectStep`: a caller with no role
  // in the project must not infer whether a segment exists in this workshop from two different denials.
  const decision = await authorize(deps.auth, {
    userId,
    orgId,
    projectId: workshopId,
    object: { kind: "project", id: workshopId },
    action: ADVANCE_AGENDA_SEGMENT_ACTION,
  });
  if (!decision.allowed) {
    throw new ProjectError(
      decision.reasonCode === "PROJECT_ROLE_INSUFFICIENT" ? "PROJECT_ROLE_INSUFFICIENT" : "NO_PROJECT_ROLE",
    );
  }

  if (requiresMergeTarget(action) && mergeIntoSegmentId === null) {
    // ⚠ This code is not in the contract `err` -- see header of `advance-agenda-segment-errors.ts`.
    throw new MergeTargetRequiredError(`action "merge" requires mergeIntoSegmentId`);
  }

  const current = await deps.segments.findById(orgId, workshopId, segmentId);
  if (current === null) {
    throw new AgendaSegmentNotFoundError(`agenda segment ${segmentId} not found in workshop ${workshopId}`);
  }
  if (isTerminalState(current.state)) {
    throw new ProjectError("SEGMENT_TERMINAL");
  }

  let result: AdvanceAgendaSegmentResult;
  try {
    result = await deps.segments.advance({
      orgId,
      workshopId,
      segmentId,
      actorId: userId,
      nextState: targetStateFor(action),
      mergedInto: requiresMergeTarget(action) ? mergeIntoSegmentId : null,
    });
  } catch (e) {
    if (isUniqueViolation(e)) {
      // Another concurrent request activated the next segment first—see file header "SEGMENT_ALREADY_ACTIVE" section.
      throw new ProjectError("SEGMENT_ALREADY_ACTIVE");
    }
    throw e;
  }

  const provenanceEventId = await deps.provenance.append({
    orgId,
    type: "agenda-segment-state-changed",
    actorId: userId,
    target: { kind: "project", id: workshopId },
    detail: {
      segmentId: result.segment.id,
      action,
      state: result.segment.state,
      mergedInto: result.segment.mergedInto,
      activatedNextSegmentId: result.activatedNext?.id ?? null,
    },
  });

  // See file header "revokedTemporaryGrants" section: post-transition is always terminal, no need to branch on action.
  const revokedTemporaryGrants = await revokeGrantsForTerminatedSegment(deps, {
    orgId,
    workshopId,
    segmentId: result.segment.id,
    actorId: userId,
  });

  return {
    segment: result.segment,
    revokedTemporaryGrants,
    provenanceEventId,
  };
}

/**
 * F127: Revoke all active temporary grants attached to this (just-terminated) segment, audit each one, and return the actual count revoked.
 * Only queries this `segmentId`—temporary grants on other segments (still pending/active) in the same workshop are unaffected.
 */
async function revokeGrantsForTerminatedSegment(
  deps: AdvanceAgendaSegmentDeps,
  args: { orgId: OrgId; workshopId: string; segmentId: string; actorId: string },
): Promise<number> {
  const { orgId, workshopId, segmentId, actorId } = args;
  const candidates = await deps.grants.findActiveBySegment(orgId, workshopId, segmentId);
  const revokedAt = deps.clock.now();
  let revoked = 0;
  for (const grant of candidates) {
    // `markRevoked` is idempotent: shared with read-side revocation in `checkTemporaryGrantAccess`,
    // so whichever arrives first takes effect once—see `temporary-grant-ports.ts` docs.
    const didRevoke = await deps.grants.markRevoked(orgId, grant.id, revokedAt, "agenda-segment-terminal");
    if (!didRevoke) continue;
    revoked += 1;
    await deps.provenance.append({
      orgId,
      type: "role-changed",
      actorId,
      target: { kind: "project", id: workshopId },
      detail: {
        op: "temp-grant-expired",
        granteeId: grant.granteeId,
        action: grant.scope.action,
        groupId: grant.scope.groupId,
        agendaSegmentId: segmentId,
        grantId: grant.id,
        revokedReason: "agenda-segment-terminal",
      },
    });
  }
  return revoked;
}

/** PostgreSQL SQLSTATE 23505 = unique_violation (same check as `pg-artifact-repository.ts` etc.). */
function isUniqueViolation(e: unknown): boolean {
  return (e as { code?: string } | null)?.code === "23505";
}
