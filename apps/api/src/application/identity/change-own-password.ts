/**
 * `changeOwnPassword` (#638 delta, iteration 2; iteration 4 adds provenance) -- signed-in user changing their own password.
 *
 * ⚠ **Different threat model** from `completePasswordReset` (`auth/password-reset.ts`), so they do not share
 *   implementation: reset uses an unauthenticated email token where possessing the token is proof of authorization;
 *   here the caller already has a live session, so `currentPassword` is the proof of authorization -- even with a valid
 *   session, the old password must be verified before writing a new hash to defend against session hijacking (delta §2).
 * ⚠ On success, revokes all sessions **except the current one** -- intentionally different from password reset's
 *   "revoke all including current" (`revokeAllForUser` vs `revokeAllForUserExcept`).
 *
 * Iteration 4: on success, writes a `password-changed` provenance event (target = caller's own account, kind `account`).
 * `detail` carries **zero** password-related bytes (no hash, no length, no policy check details) -- auditing answers
 * "did this event happen", not "what did the password become"; stuffing the latter into `detail` would turn an
 * append-only table into a permanent password-change metadata store, which no acceptance criterion asks for.
 * The only recorded field is `revokedSessionCount`, which is already a first-class field of contract `out` answering
 * "how many devices were signed out after the password change".
 */
import { checkPassword } from "../../domain/auth/password-policy";
import type { OrgId } from "../../domain/org-id";
import type { CredentialRepository, PasswordHasher, SessionTokenStore } from "../auth/ports";
import type { ProvenanceWriter } from "../provenance/ports";

export class ChangeOwnPasswordError extends Error {
  constructor(readonly reasonCode: "CURRENT_PASSWORD_INVALID" | "PASSWORD_POLICY_VIOLATION") {
    super(reasonCode);
  }
}

export interface ChangeOwnPasswordDeps {
  readonly credentials: CredentialRepository;
  readonly hasher: PasswordHasher;
  readonly sessions: SessionTokenStore;
  readonly clock: { now(): Date };
  readonly provenance: ProvenanceWriter;
}

export interface ChangeOwnPasswordInput {
  readonly userId: string;
  readonly orgId: OrgId;
  /** The session that initiated this request -- excluded during revocation so the user is not signed out of their own session. */
  readonly currentSessionId: string;
  readonly currentPassword: string;
  readonly newPassword: string;
}

export interface ChangeOwnPasswordOutput {
  readonly changed: true;
  readonly revokedSessionCount: number;
}

export async function changeOwnPassword(
  deps: ChangeOwnPasswordDeps,
  input: ChangeOwnPasswordInput,
): Promise<ChangeOwnPasswordOutput> {
  // Check strength first -- same ordering rationale as `completePasswordReset`: a mistyped new password should not burn anything else first.
  // There is no one-time token to burn here, but checking strength first is still a faster fail path and independent of old-password verification order.
  const rejection = checkPassword(input.newPassword);
  if (rejection) throw new ChangeOwnPasswordError("PASSWORD_POLICY_VIOLATION");

  const cred = await deps.credentials.findByUserId(input.userId);
  // Theoretically unreachable -- caller is authenticated and `userId` comes from the session subject. Still handled explicitly to avoid null dereference.
  if (!cred) throw new ChangeOwnPasswordError("CURRENT_PASSWORD_INVALID");

  const ok = await deps.hasher.verify(input.currentPassword, cred.passwordHash);
  if (!ok) throw new ChangeOwnPasswordError("CURRENT_PASSWORD_INVALID");

  await deps.credentials.updatePasswordHash(input.userId, await deps.hasher.hash(input.newPassword));

  const revokedSessionCount = await deps.sessions.revokeAllForUserExcept(
    input.userId,
    input.currentSessionId,
    deps.clock.now(),
  );

  await deps.provenance.append({
    orgId: input.orgId,
    type: "password-changed",
    actorId: input.userId,
    target: { kind: "account", id: input.userId },
    detail: { revokedSessionCount },
  });

  return { changed: true, revokedSessionCount };
}
