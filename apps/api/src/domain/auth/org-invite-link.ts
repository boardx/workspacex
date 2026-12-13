/**
 * Domain rules for shared organization invite links (shared-invite-links delta) -- pure functions,
 * no DB or HTTP.
 *
 * Division of responsibilities with `org-invite.ts` (single-person invite): historical review
 * predicates live there — "inviting an admin requires dual review" and "creating an admin-level
 * shared link requires dual review" are two application points of the same invariant (O-28 #6)
 * with the same predicate (granted role), so avoid duplicating `role === "admin"` here.
 *
 * Activation (transactional I-1) and seat quotas (locked in repository) deliberately do not live here.
 */
import { createHash, randomBytes } from "node:crypto";


/**
 * Three validity tiers -> milliseconds (decisions #1/#2). Single source of truth across the repo:
 * contract `OrgInviteLinkExpiry` declares the tier set, and this map declares each tier's duration;
 * the frontend only renders tier labels and never computes dates. Same pattern as
 * `ORG_INVITE_LINK_VALIDITY_MS` (7-day single invite): no SQL DEFAULT interval; application computes `expires_at`.
 */
export const ORG_INVITE_LINK_EXPIRY_MS = {
  "1d": 1 * 24 * 60 * 60 * 1000,
  "7d": 7 * 24 * 60 * 60 * 1000,
  "30d": 30 * 24 * 60 * 60 * 1000,
} as const;

export type OrgInviteLinkExpiryKind = keyof typeof ORG_INVITE_LINK_EXPIRY_MS;

/**
 * Link token. Long-lived secret — holding it grants org membership until expiry/exhaustion.
 * 256-bit CSPRNG, base64url (same spec/rationale as `newOrgInviteToken`).
 */
export function newOrgInviteLinkToken(): string {
  return randomBytes(32).toString("base64url");
}

/**
 * Persisted token format: SHA-256 hex. Plaintext is never stored (delta `contract.md`):
 * unlike short-lived single-use invites, shared links are long-lived, so DB leakage impact
 * is much higher. Unsalted/unstretched because 256-bit CSPRNG entropy makes brute force
 * infeasible while keeping activation lookups fast.
 */
export function hashOrgInviteLinkToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Link row ID. Opaque (no derivable info) since it appears in lists and logs. */
export function newOrgInviteLinkId(): string {
  return `oil-${randomBytes(12).toString("hex")}`;
}

/** Stored subset of contract `OrgInviteLinkStatus`. See `deriveOrgInviteLinkStatus`. */
export type StoredLinkStatus = "pending-review" | "active" | "revoked";
export type DerivedLinkStatus = StoredLinkStatus | "expired" | "exhausted";

/**
 * Stored status + clock + usage count -> five display/decision states. Single derivation rule
 * shared by listing and activation (activation mirrors it in SQL WHERE; tests assert parity in
 * `shared-invite-links.test.ts`).
 *
 * Precedence: revoked > pending-review > expired > exhausted > active.
 * `revoked` overrides all (explicit human action); `expired` precedes `exhausted` because
 * time expiry is irreversible whereas usage caps are conceptually adjustable.
 */
export function deriveOrgInviteLinkStatus(row: {
  readonly status: StoredLinkStatus;
  readonly expiresAt: Date | null;
  readonly maxUses: number | null;
  readonly usedCount: number;
  readonly now: Date;
}): DerivedLinkStatus {
  if (row.status === "revoked") return "revoked";
  if (row.status === "pending-review") return "pending-review";
  if (row.expiresAt !== null && row.expiresAt.getTime() <= row.now.getTime()) return "expired";
  if (row.maxUses !== null && row.usedCount >= row.maxUses) return "exhausted";
  return "active";
}
