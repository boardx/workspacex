/**
 * Domain rules for organization member invitations (F10 / UC-1.6) -- innermost layer,
 * pure functions, no DB or HTTP.
 *
 * ## What is NOT here matters more than what is
 *
 * No "activation": I-1 (consume token + create org_membership + write role/team atomically)
 * is a transactional property that pure functions cannot enforce; it is tested directly against
 * real transactions in `tests/auth/activation-member-creation-atomic.test.ts`.
 *
 * No "reading server-recorded role": I-2 (server record is authoritative over link claims) is
 * a lookup property. Here we only centralize the `claimed vs recorded` comparison (`detectTamper`)
 * so audit logging and assertions share one definition.
 */
import { randomBytes } from "node:crypto";

/**
 * Activation link TTL — single source of truth across the repo: 7 days (O-28 #4).
 *
 * ⚠ Why not in `AUTH_POLICY`: `KNOWN_CONTRACT_GAPS.OA3` notes that `AUTH_POLICY` only has
 *   `resetLinkHours` and adding a duplicate policy constant in `org-admin.ts` would split
 *   policy numbers. Following `INVITE_CODE_VALIDITY_MS` (90 days, `registration.ts`), this
 *   constant is the sole definition, with no SQL `DEFAULT now() + interval`; application
 *   computes `expires_at` before writing. OA3 remains open for a human ruling.
 */
export const ORG_INVITE_LINK_VALIDITY_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Activation token. Secret — holding it grants membership in the organization.
 *
 * 256-bit CSPRNG, base64url (same spec/rationale as `newVerificationToken`).
 * ⚠ Deliberately does NOT encode orgId / role / email: a decodable token merely moves
 *   plaintext role claims from query params into the token without shrinking the I-2 attack surface.
 */
export function newOrgInviteToken(): string {
  return randomBytes(32).toString("base64url");
}

/** Invitation row ID. Not derivable from email since it appears in URLs and logs. */
export function newOrgInviteId(): string {
  return `oi-${randomBytes(12).toString("hex")}`;
}

/**
 * Claims carried in the invite link — untrusted input, as the type name signals.
 *
 * Exists solely to record tamper attempts in security audit logs (`usecases.md` `ActivateOrgMember`).
 */
export interface UntrustedLinkClaims {
  readonly orgId: string | null;
  readonly orgRole: string | null;
  readonly teamId: string | null;
}

/** Server-recorded grant — actual granted identity always equals this. */
export interface ServerRecordedGrant {
  readonly orgId: string;
  readonly orgRole: string;
  readonly teamId: string | null;
}

/**
 * Checks whether any untrusted link claim mismatches the server-recorded grant.
 *
 * ⚠ `null` claims are NOT tampering: omitting a field in the link is not forging it.
 *   Treating absence as mismatch would flood audit logs on every normal activation.
 */
export function detectTamper(
  claims: UntrustedLinkClaims,
  actual: ServerRecordedGrant,
): boolean {
  if (claims.orgId !== null && claims.orgId !== actual.orgId) return true;
  if (claims.orgRole !== null && claims.orgRole !== actual.orgRole) return true;
  if (claims.teamId !== null && claims.teamId !== actual.teamId) return true;
  return false;
}

/* ═══════════════════════ F11 / O-28 #6: Dual review ═══════════════════════ */

/**
 * I-4: inviter cannot self-approve.
 *
 * ⚠ Kept as one helper instead of scattering `reviewerId !== invitedBy` across repo and use cases.
 * Historical review keeps one self-review predicate for its internal replay tests.
 *
 * ⚠ When an org has only one admin, this automatically blocks all review attempts (that admin
 *   is necessarily `invitedBy`), satisfying `usecases.md` ("never degrade to single-admin
 *   self-approval when no second admin exists") with no extra branch.
 */
export function isSelfReview(reviewerId: string, invitedBy: string): boolean {
  return reviewerId === invitedBy;
}

/** TTL for tokens issued after dual-review approval. Reuses the same constant as initial invites. */
export const ORG_INVITE_REVIEW_TOKEN_VALIDITY_MS = ORG_INVITE_LINK_VALIDITY_MS;
