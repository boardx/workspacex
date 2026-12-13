/**
 * `ReviewOrgInviteLink` (Decision ③ / O-28⑥ applicability extension) -- orchestration.
 *
 * Exact same division of responsibility as `reviewAdminInvite`: unauthorized check + token generation
 * happen here, while "who may approve" (`isSelfReview` -- same function) and "post-review state"
 * happen inside the repository lock.
 * Approve = issue: the token is generated only at approval time, and plaintext is returned to the
 * approver only once; the expiry window starts at approval (`ORG_INVITE_LINK_EXPIRY_MS[link.expiry]`,
 * tier read from the row by the repository).
 */
import {
  hashOrgInviteLinkToken,
  newOrgInviteLinkToken,
} from "../../domain/auth/org-invite-link";
import type { OrgId } from "../../domain/org-id";
import { OrgAdminError } from "./org-invite-errors";
import type { OrgInviteLinkRepository } from "./org-invite-link-ports";

export interface ReviewOrgInviteLinkDeps {
  readonly repo: OrgInviteLinkRepository;
  readonly now?: () => Date;
}

export interface ReviewOrgInviteLinkInput {
  readonly orgId: OrgId;
  readonly reviewerId: string;
  readonly reviewerOrgRole: string;
  readonly linkId: string;
  readonly decision: "approve" | "reject";
}

export interface ReviewOrgInviteLinkOutput {
  readonly status: "active" | "revoked";
  /** Non-null only on the actual issuance call (null on reject / idempotent replay). */
  readonly linkToken: string | null;
  readonly expiresAt: Date | null;
}

export async function reviewOrgInviteLink(
  deps: ReviewOrgInviteLinkDeps,
  input: ReviewOrgInviteLinkInput,
): Promise<ReviewOrgInviteLinkOutput> {
  if (input.reviewerOrgRole !== "admin") throw new OrgAdminError("PROJECT_ROLE_INSUFFICIENT");

  const now = (deps.now ?? (() => new Date()))();
  const approve = input.decision === "approve";
  // ⚠ `expiresAt` is computed in the repository: window duration depends on the **tier stored on the link row** (1d/7d/30d),
  //   which can only be read inside the lock. Here we only generate the token.
  const token = approve ? newOrgInviteLinkToken() : null;

  const result = await deps.repo.review({
    orgId: input.orgId,
    linkId: input.linkId,
    reviewerId: input.reviewerId,
    decision: input.decision,
    now,
    tokenHash: token === null ? null : hashOrgInviteLinkToken(token),
    expiresAt: null, // Repository computes from the row's tier; this field is reserved for a future "allow changing tier on approval" extension.
  });

  if (!result.ok) {
    if (result.reason === "self-review") throw new OrgAdminError("INVITE_SELF_REVIEW_FORBIDDEN");
    if (result.reason === "not-found") throw new OrgAdminError("INVITE_NOT_FOUND");
    throw new OrgAdminError("VERSION_CHANGED");
  }

  // Plaintext is returned only on the call that actually persists issuance (same rule as `review-admin-invite.ts`).
  return {
    status: result.status,
    linkToken: result.tokenIssued ? token : null,
    expiresAt: result.expiresAt,
  };
}
