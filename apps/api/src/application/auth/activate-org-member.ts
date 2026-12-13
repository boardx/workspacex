import { issueInvitationSession } from "./issue-invitation-session";
import type { LoginOutput } from "./login";
/**
 * `ActivateOrgMember` (F10 / UC-1.6) -- Invitee opens the activation link and becomes an org member.
 *
 * ## The largest privilege-escalation surface in this use case, and which layer blocks it
 *
 * usecases.md: "Any orgId / orgRole / teamId carried in the request are **always ignored**;
 * actual grants are always the server-recorded values (I-2)." This rests on three layers; missing
 * any one makes it toothless:
 *
 *   1. Contract layer: `activateOrgMember.in` **does not even have** those three fields
 *      ("ignoring a field" is implementation discipline and gets forgotten; "the field does not
 *      exist" is a contract fact).
 *   2. Use-case layer: this file names the claimed values `untrustedClaims` and passes them
 *      **only** to audit logging, never to any assignment.
 *   3. Repository layer: granted values are SELECTed inside the transaction from the `org_invites` row.
 *      This is the real defense -- the first two layers cannot stop someone from swapping the third
 *      INSERT parameter with an input argument in the repository.
 *      The counterexample in `tests/auth/activation-link-tamper-server-authoritative.test.ts`
 *      removes layer 3, and the assertion fails immediately.
 *
 * ## Password policy reuses phase-00, no duplicate
 *
 * `AUTH_POLICY.passwordMinLen` + weak-password dictionary (O-28 #1). This file calls the **same**
 * `domain/auth/password-policy.checkPassword` as registration, not a "let's also check length"
 * copy -- a second copy always drifts when someone tightens registration while activation stays
 * untouched, leaving the newest org members with the weakest passwords.
 *
 * ## Session
 *
 * Contract `out.sessionId` is non-empty: successful activation logs the user in immediately
 * (O-28 #5 -- clicking the one-time activation link already proves email ownership, no second
 * verification email). Thus new accounts created via this path are **verified**, unlike unverified
 * accounts from `registerWithInvite`; that is not an inconsistency, it reflects different levels
 * of proof.
 */
import type { PasswordHasher, SessionTokenStore, TokenFactory } from "./ports";
import type { OrgInviteRepository } from "./org-invite-ports";
import type { UntrustedLinkClaims } from "../../domain/auth/org-invite";
import { checkPassword } from "../../domain/auth/password-policy";
import { newUserId } from "../../domain/auth/registration";
import { SESSION_TTL_MS, type SessionRecord } from "../../domain/auth/session-lifetime";
import { UNKNOWN_DEVICE } from "../../domain/auth/device-fingerprint";
import { PasswordPolicyError } from "./errors";
import { OrgAdminError } from "./org-invite-errors";

export interface ActivateOrgMemberDeps {
  readonly repo: OrgInviteRepository;
  readonly hasher: PasswordHasher;
  readonly sessions: SessionTokenStore;
  /** Session id factory. Same port as the login path -- two id generators mean two predictability profiles. */
  readonly tokens: TokenFactory;
  readonly now?: () => Date;
}

export interface ActivateOrgMemberInput {
  readonly token: string;
  readonly inboxInviteId?: string;
  readonly mode: "new-account" | "existing-account";
  /** `new-account` only. ⚠ No email: email comes from the invite row. */
  readonly profile: { readonly name: string; readonly password: string } | null;
  /** `existing-account` only: userId already authenticated by the Guard. */
  readonly existingUserId: string | null;
  /**
   * Claimed values carried in the link query string. **Zero effect on grants**, used only for
   * security auditing. Pass three nulls if the caller did not supply them.
   */
  readonly untrustedClaims: UntrustedLinkClaims;
}

export interface ActivateOrgMemberOutput {
  readonly userId: string;
  readonly orgId: string;
  readonly orgRole: string;
  readonly teamId: string | null;
  readonly sessionId: string;
  readonly session: LoginOutput;
  /** For interface-layer logging; excluded from the response body. */
  readonly tamperRecorded: boolean;
}

export async function activateOrgMember(
  deps: ActivateOrgMemberDeps,
  input: ActivateOrgMemberInput,
): Promise<ActivateOrgMemberOutput> {
  const now = (deps.now ?? (() => new Date()))();

  // The two branches' inputs are mutually exclusive and checked **before** querying the DB with the token.
  // Doing it the other way (query DB first, then check shape) would let malformed requests act as token probes.
  if (input.mode === "new-account") {
    if (input.profile === null) throw new OrgAdminError("INVITE_NOT_FOUND");
  } else if (input.existingUserId === null) {
    throw new OrgAdminError("INVITE_NOT_FOUND");
  }

  // Compute the password hash outside the transaction (same reason as `registerWithInvite`: bcrypt cost-12
  // takes hundreds of ms; putting it in the transaction holds the lock on the invite row that long, serializing concurrent activations).
  let newAccount: { userId: string; displayName: string; passwordHash: string } | null = null;
  if (input.mode === "new-account" && input.profile !== null) {
    // Same `checkPassword` as registration (O-28 #1), not a "let's also check length" copy.
    const rejection = checkPassword(input.profile.password);
    if (rejection !== null) throw new PasswordPolicyError(rejection);
    newAccount = {
      userId: newUserId(),
      displayName: input.profile.name,
      passwordHash: await deps.hasher.hash(input.profile.password),
    };
  }

  const result = await deps.repo.activate({
    token: input.token,
    ...(input.inboxInviteId && { inboxInviteId: input.inboxInviteId }),
    now,
    newAccount,
    existingUserId: input.mode === "existing-account" ? input.existingUserId : null,
    // Passed all the way to the repository solely for the audit table. It appears three times in this chain, with the same name each time.
    untrustedClaims: input.untrustedClaims,
  });

  if (!result.ok) {
    if (result.reason === "account-mismatch") throw new OrgAdminError("INVITE_ACCOUNT_MISMATCH");
    if (result.reason === "quota-exhausted") throw new OrgAdminError("QUOTA_EXHAUSTED");
    // ⚠ All four invalid states share one code (V10). `already-member` is different: it guides the user to log in,
    // and leaks nothing beyond "does this org exist" -- the caller already holds a valid token.
    throw new OrgAdminError(
      result.reason === "already-member" ? "INVITE_ALREADY_MEMBER" : "INVITE_NOT_FOUND",
    );
  }

  const grant = result.grant;

  // Issue the session **after** the transaction, not inside it.
  //
  // Sessions live in Redis while the transaction is in PostgreSQL: putting it inside cannot achieve atomicity,
  // and would turn "Redis is down" into "member creation failed". Here the failure mode is "member created but no session",
  // where the user simply logs in again since they are already in `org_memberships` -- the recoverable half of the two partial states.
  const record: SessionRecord = {
    id: deps.tokens.sessionId(),
    userId: grant.userId,
    currentOrgId: grant.orgId,
    issuedAt: now.getTime(),
    expiresAt: now.getTime() + SESSION_TTL_MS,
    revokedAt: null,
    /*
     * Three F03 fields. ⚠ **This path does not collect device context, and states so explicitly rather than leaving them blank.**
     *
     * Activation is an F10 use case whose `interface` layer does not pass down `User-Agent` / peer address.
     * Adding parameters here would change F10's use-case signature -- exceeding F03's scope discipline.
     * Using fallback values means sessions created via activation links appear as `Unknown device` in
     * the "Devices & Sessions" list. That is the truth (we genuinely don't know), whereas putting
     * `"Web"` would be a lie.
     *
     * => Logged on issue #55: F10's activation path should collect device context just like login.
     */
    device: UNKNOWN_DEVICE,
    location: null,
    lastActiveAt: now.getTime(),
  };
  const session = await issueInvitationSession(deps.sessions, record);

  return {
    userId: grant.userId,
    // ⚠ Echo back the server-recorded values verbatim. None of these four fields comes from `input`.
    orgId: grant.orgId,
    orgRole: grant.orgRole,
    teamId: grant.teamId,
    sessionId: record.id,
    session,
    tamperRecorded: grant.tamperRecorded,
  };
}
