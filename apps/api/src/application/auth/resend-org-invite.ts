/**
 * `ResendOrgInvite` (#363 / I-6) -- orchestration. Agnostic to HTTP and PostgreSQL.
 *
 * ## Business rules are not invented here; sources for each:
 *
 * This feature simply wires an **orphan contract operation** to a route (contract `org-admin.ts:334` already existed
 * with zero controller hits). All rules already live in the repo; this file just connects them:
 *
 * - "Resend = issue new token + invalidate old token, **non-idempotent**" -> `packages/contracts/src/org-admin.ts`
 *   `resendOrgInvite` comment verbatim, plus migration 0022 `org_invite_tokens_live_uniq` comment
 *   ("otherwise the old link could still activate after resend, defeating the entire purpose of I-6").
 * - Thresholds `resendCooldownSeconds` / `resendDailyMax` -> named in the same contract comment,
 *   with values in `AUTH_POLICY` (phase-00 contract, **single source across the repo**). Read it here; do not duplicate.
 * - Token format and TTL -> `newOrgInviteToken` / `ORG_INVITE_LINK_VALIDITY_MS` in `domain/auth/org-invite.ts`.
 *   Same generator and constant as initial invite and review approval.
 *
 * ## One explicit decision with no prior source
 *
 * Contract `err` lists `MAIL_UNAVAILABLE`, but **email delivery is out of scope for this repo currently** --
 * `invite-org-member.ts` header states "embedding the token into an email is outside F10 scope".
 * => This use case **never** produces `MAIL_UNAVAILABLE`. It is not forgotten; there is simply no failing mail-sending step
 *    on this path yet. Once delivery is wired, that code will be thrown by the delivery adapter, not here.
 */
import { auth as C } from "@repo/contracts";
import { newOrgInviteToken, ORG_INVITE_LINK_VALIDITY_MS } from "../../domain/auth/org-invite";
import type { OrgId } from "../../domain/org-id";
import { OrgAdminError } from "./org-invite-errors";
import type { OrgInviteRepository } from "./org-invite-ports";

export interface ResendOrgInviteDeps {
  readonly repo: OrgInviteRepository;
  readonly now?: () => Date;
}

export interface ResendOrgInviteInputUc {
  readonly orgId: OrgId;
  /** Caller already authenticated by Guard. Never read from the request body. */
  readonly actorId: string;
  /** Caller's role in **this organization**, loaded from DB by the interface layer and passed in. */
  readonly actorOrgRole: string;
  readonly inviteId: string;
}

export interface ResendOrgInviteOutput {
  /** ⚠ Always `true`: reaching here means the new token is already persisted. `false` would be an unreachable lie. */
  readonly newTokenIssued: boolean;
  /** Seconds to wait before the next resend is allowed. */
  readonly cooldownSec: number;
  /**
   * Plaintext newly issued token (invite-link-and-reads delta 1, coord-main 2026-08-11 decision A).
   * **Appears only in this single response**: the old token was invalidated in the same transaction (I-6),
   * and neither lists nor replays can retrieve it. The caller (admin) assembles the activation link for the invitee
   * or discards it; never re-persist.
   */
  readonly activationToken: string;
}

export async function resendOrgInvite(
  deps: ResendOrgInviteDeps,
  input: ResendOrgInviteInputUc,
): Promise<ResendOrgInviteOutput> {
  // Authorization. Checks the same identity layer (org role) as `reviewAdminInvite` / `inviteOrgMember`.
  //
  // ⚠ **Must run before any DB lookup by `inviteId`**: placing it afterwards would let a non-admin enumerate
  //   invite IDs of other orgs by distinguishing `INVITE_NOT_FOUND` vs `PROJECT_ROLE_INSUFFICIENT`.
  //   Anti-enumeration relies on **check order**, not merely matching error codes.
  if (input.actorOrgRole !== "admin") throw new OrgAdminError("PROJECT_ROLE_INSUFFICIENT");

  const now = (deps.now ?? (() => new Date()))();

  // Token is generated here, persisted, and **returned once in this response** (delta 1) -- not read back from DB:
  // the repository return value intentionally omits `token`, adding zero re-readable paths.
  const token = newOrgInviteToken();

  const result = await deps.repo.resendOrgInvite({
    orgId: input.orgId,
    inviteId: input.inviteId,
    now,
    token,
    tokenExpiresAt: new Date(now.getTime() + ORG_INVITE_LINK_VALIDITY_MS),
    cooldownSeconds: C.AUTH_POLICY.resendCooldownSeconds,
    dailyMax: C.AUTH_POLICY.resendDailyMax,
  });

  if (!result.ok) {
    if (result.reason === "rate-limited") throw new OrgAdminError("RATE_LIMITED");
    if (result.reason === "not-found") throw new OrgAdminError("INVITE_NOT_FOUND");
    // `not-resendable`: the invite **exists**, but its state has already moved on (pending review / revoked / used).
    // Handled the same way and for the same reason as `already-decided` in `reviewAdminInvite`.
    throw new OrgAdminError("VERSION_CHANGED");
  }

  // ⚠ Decision A (invite-link-and-reads delta 1) supersedes the old "token never in return value" rule: this single
  //   response is the only time the token leaves the issuance path -- the resender is the admin who just triggered issuance,
  //   so returning it once creates no "re-read anytime" path (repo return values and lists still omit `token`).
  return {
    newTokenIssued: result.newTokenIssued,
    cooldownSec: result.cooldownSec,
    activationToken: token,
  };
}
