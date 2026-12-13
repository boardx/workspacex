/**
 * `JoinOrgWithInvite` (F22) -- O-12 / UC-1.5 R10 / V10.
 *
 * A signed-in account uses a **new invite code** to create a second organization. O-12 verbatim:
 *
 *   > **An existing account using a new invite code to create a second organization is a valid path**
 *   > and must not be rejected with "email already registered"; **do not create a new account** --
 *   > only create the organization and make the account its admin (otherwise one email gets multiple
 *   > accounts, conflicting with UC-1.1 "the same person always signs into the same account").
 *
 * ## Relationship to `registerWithInvite`: not a branch of it
 *
 * `registerWithInvite` answers `EMAIL_TAKEN` for an existing email, and **must** do so --
 * its caller is an anonymous visitor; attaching a new org to an existing account by email alone
 * would mean "knowing someone's email + having a code = becoming admin of their org".
 * The two paths differ by **who the caller is**, not by parameters. Merging them would let a request
 * body field decide that.
 *
 * ## Why this checks email verification while registration does not
 *
 * At registration time the account is brand new and naturally unverified (I-8 relies on this).
 * Here the caller is already **signed in** -- step 4 of `Login` already blocks unverified accounts,
 * so normally this check is always true. It stays because it guards an abnormal case: sessions last
 * 30 days, and verification status can be revoked mid-session (admin corrects email, compliance
 * re-verification). Without this check, a revoked account could still use an old session to
 * **create a new organization** even though it should not even be able to log in.
 */
import { newOrgId } from "../../domain/auth/registration";
import { AuthError, InviteCodeInvalidError } from "./errors";
import type { CredentialRepository, RegistrationRepository } from "./ports";

export interface JoinOrgDeps {
  readonly repo: RegistrationRepository;
  readonly credentials: CredentialRepository;
}

export interface JoinOrgInput {
  /** Authenticated by Guard. ⚠ Never read from the request body -- that is the spoofable field noted in C9. */
  readonly userId: string;
  readonly code: string;
  readonly orgName: string;
}

export interface JoinOrgOutput {
  readonly orgId: string;
}

export async function joinOrgWithInvite(
  deps: JoinOrgDeps,
  input: JoinOrgInput,
): Promise<JoinOrgOutput> {
  const cred = await deps.credentials.findByUserId(input.userId);
  // Session is valid but the account is gone: neither "invalid invite code" nor 500.
  // Return `SESSION_REVOKED` -- from the caller's perspective, the credential no longer represents anyone.
  if (cred === null) throw new AuthError("SESSION_REVOKED");
  if (cred.emailVerifiedAt === null) throw new AuthError("EMAIL_NOT_VERIFIED");

  const result = await deps.repo.joinExistingUserToNewOrg({
    code: input.code,
    userId: input.userId,
    // ⚠ Same generator as registration. Org id is an RLS input (`app.current_org`);
    // different id shapes across the two paths would break RLS shape assertions for half the orgs.
    orgId: newOrgId(),
    orgName: input.orgName,
  });

  // Not found / already redeemed / expired / revoked -- all four map to a single code.
  // Splitting them would let brute-forcers prune the 14-char code space by hit rate (`usecases.md`).
  if (!result.ok) throw new InviteCodeInvalidError();

  return { orgId: result.orgId };
}
