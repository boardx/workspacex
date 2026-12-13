/**
 * `ReviewAdminInvite` (F11 / O-28 ⑥) -- orchestration. Knows nothing about HTTP or PostgreSQL.
 *
 * Does two things: (1) authorization check (only admins can review), (2) token generation/omission --
 * generates a new token on approve (using the **same** generator and TTL constant as initial
 * invites, see `domain/auth/org-invite.ts`), and nothing on reject. "Who may review" and "resulting
 * status" are not decided here -- the former is the pure function `isSelfReview`, and the latter
 * happens under the repository lock (check and write must share a lock; see `ReviewOrgInviteInput`
 * in `org-invite-ports.ts`).
 */
import { newOrgInviteToken, ORG_INVITE_REVIEW_TOKEN_VALIDITY_MS } from "../../domain/auth/org-invite";
import type { OrgId } from "../../domain/org-id";
import { OrgAdminError } from "./org-invite-errors";
import type { OrgInviteRepository } from "./org-invite-ports";

export interface ReviewAdminInviteDeps {
  readonly repo: OrgInviteRepository;
  readonly now?: () => Date;
}

export interface ReviewAdminInviteInput {
  readonly orgId: OrgId;
  /** Caller authenticated by the Guard. Never read from the request body -- sole source of truth for "who reviewed". */
  readonly reviewerId: string;
  readonly reviewerOrgRole: string;
  readonly inviteId: string;
  readonly decision: "approve" | "reject";
}

export interface ReviewAdminInviteOutput {
  readonly status: "pending" | "revoked";
  /**
   * ⚠ Always false when `decision = "reject"`; true on first `approve` (positive half of I-3:
   *   must issue upon approval); false on idempotent replay (repeated approve, repository
   *   `replayed` branch) -- no new token was issued by this call.
   */
  readonly tokenIssued: boolean;
  /**
   * Plaintext single-use activation token (coord-main 2026-08-11 D2 Ruling A): non-null only when
   * **this call actually issued it** (`tokenIssued = true`) -- omitted on reject / idempotent
   * replay, matching `activationToken` semantics in `inviteOrgMember` / `resendOrgInvite`.
   */
  readonly activationToken: string | null;
}

export async function reviewAdminInvite(
  deps: ReviewAdminInviteDeps,
  input: ReviewAdminInviteInput,
): Promise<ReviewAdminInviteOutput> {
  // Only admins can review -- same identity layer (org role) as `InviteOrgMember`, not project role.
  if (input.reviewerOrgRole !== "admin") throw new OrgAdminError("PROJECT_ROLE_INSUFFICIENT");

  const now = (deps.now ?? (() => new Date()))();
  const approve = input.decision === "approve";
  const token = approve ? newOrgInviteToken() : null;
  const tokenExpiresAt = approve ? new Date(now.getTime() + ORG_INVITE_REVIEW_TOKEN_VALIDITY_MS) : null;

  const result = await deps.repo.reviewAdminInvite({
    orgId: input.orgId,
    inviteId: input.inviteId,
    reviewerId: input.reviewerId,
    decision: input.decision,
    now,
    token,
    tokenExpiresAt,
  });

  if (!result.ok) {
    if (result.reason === "self-review") throw new OrgAdminError("INVITE_SELF_REVIEW_FORBIDDEN");
    if (result.reason === "not-found") throw new OrgAdminError("INVITE_NOT_FOUND");
    // `already-decided`: invite exists but is no longer awaiting-review -- another admin already
    // approved/rejected it, or it was revoked. The losing concurrent call gets **this**, not
    // INVITE_NOT_FOUND: the invite still exists, its state has just moved on.
    throw new OrgAdminError("VERSION_CHANGED");
  }

  // Return token only when actually persisted (`tokenIssued`) -- on replay `tokenIssued=false`,
  // so the freshly generated token was not stored and must never be leaked as a valid link.
  return { status: result.status, tokenIssued: result.tokenIssued, activationToken: result.tokenIssued ? token : null };
}
