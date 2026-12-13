/**
 * `JoinApplicationRepository` -- persistence port for F13 exception #2
 * (UC-1.2 R4 / contracts/org-admin `ApplyForJoin` `ReviewJoinApplication`).
 *
 * ⚠ **Contract `applyForJoin.err` and `usecases.md` contradict each other on `JOIN_PENDING_APPROVAL`**;
 *   this implementation does not take sides (never pick a side on spec contradictions; see AGENTS.md):
 *     - `usecases.md` says verbatim "duplicate application returns the existing ticket (idempotent)"
 *       -- i.e. **succeeds** returning the existing applicationId.
 *     - `packages/contracts/src/org-admin.ts` lists `JOIN_PENDING_APPROVAL` in `applyForJoin.err`,
 *       implying it is an **error**.
 *   This implementation follows `usecases.md` literally (idempotent => `out`, does not `throw`)
 *   because that is the user-visible behavior asserted by F13
 *   `tests/auth/join-apply-pending-approval.test.ts` (clicking "Apply to facilitator" twice should
 *   not error). `OrgAdminError("JOIN_PENDING_APPROVAL")` keeps a comment in `apply-for-join.ts`
 *   registering this contradiction for future resolution, rather than silently swallowing it and
 *   pretending both docs agreed.
 */
import type { OrgId } from "../../domain/org-id";

export interface ApplyForJoinAttempt {
  readonly token: string;
  /** Normalized (same `normalizePhone` used by `upsertParticipantRoster`). */
  readonly phone: string;
  /** Used by the repository if a new application ticket is created; **unused** when hitting an existing pending ticket (returns existing id). */
  readonly candidateApplicationId: string;
  readonly now: Date;
}

export interface JoinApplicationGrant {
  readonly applicationId: string;
  readonly status: "pending";
  /** true = hit an existing pending ticket, no new row created (idempotent replay). */
  readonly reusedApplication: boolean;
}

export type ApplyForJoinOutcome =
  | { readonly ok: true; readonly grant: JoinApplicationGrant }
  /** Same link-invalidation classification as `JoinByGroupLink` (reuses the same `linkUsability` check). */
  | { readonly ok: false; readonly reason: "not-found" | "revoked" | "expired" | "used" };

export interface ReviewJoinApplicationAttempt {
  readonly orgId: OrgId;
  readonly applicationId: string;
  readonly actorId: string;
  readonly decision: "approve" | "reject";
  /** Required when `decision = "approve"`; ignored by the repository for `reject`. */
  readonly groupId: string | null;
  /** Used by the repository if a new roster entry must be created on approval. */
  readonly candidateParticipantId: string;
  readonly now: Date;
}

export interface ReviewJoinApplicationGrant {
  readonly applicationId: string;
  readonly status: "approved" | "rejected";
}

export type ReviewJoinApplicationOutcome =
  | { readonly ok: true; readonly grant: ReviewJoinApplicationGrant }
  | { readonly ok: false; readonly reason: "not-found" | "already-reviewed" };

export interface JoinApplicationRepository {
  /** Application side: locate token -> check usability -> idempotent upsert of pending ticket. Does not touch `project_participants`. */
  apply(input: ApplyForJoinAttempt): Promise<ApplyForJoinOutcome>;
  /**
   * Review side: approve = in one transaction "write roster + assign group + mark ticket approved";
   * reject = only mark ticket rejected. Conditional UPDATE (`WHERE status = 'pending'`) prevents
   * two facilitators from concurrently processing the same ticket.
   */
  review(input: ReviewJoinApplicationAttempt): Promise<ReviewJoinApplicationOutcome>;
}

export const JOIN_APPLICATION_REPOSITORY = Symbol("JoinApplicationRepository");
