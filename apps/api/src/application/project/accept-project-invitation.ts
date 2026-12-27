/**
 * General project invitations (#4787) · three invitee-side use cases: preview / logged-in accept / anonymous activate (brand-new user).
 *
 * ## Only two places grant org membership (all other entry points keep their org-member gate strict)
 *
 *   ① `activateProjectInvitation`  brand-new user (no account, not in org): create account + org membership + project collaborator
 *   ② `acceptProjectInvitation`    logged-in user not yet a member of the project's org: org membership + project collaborator
 *
 * Both grant `INVITED_ORG_ROLE` (`consultant`: the only one of the four org roles without any management privileges --
 * `admin` manages the whole org, `lead` can create/manage projects, `compliance` accesses audit trails and compliance ops).
 * The project role is always `collaborator`. Neither value comes from the request. The "target must already be an org member"
 * gate in `addNonWorkshopMember` / `acceptProjectInvite` is untouched.
 *
 * ## Reuse `activateOrgMember`'s account-creation and onboarding internals; do not build a second registration flow
 *
 * Password policy (same `checkPassword`), user id (`newUserId`), slow hash computed outside the transaction, session issued
 * **after** the transaction (`issueInvitationSession`; if Redis is down ⇒ account and membership are created without a session,
 * recoverable by logging in -- the recoverable one of the two partial-failure modes). The two INSERTs into `credentials` /
 * `org_memberships` live in the repository (the org-invite ones are inline in its repository with no reusable helper, so we
 * write the same two INSERTs over the same columns here).
 *
 * ## Email verification
 *
 *   · Email invite: token arrived via email ⇒ email ownership proven ⇒ account is immediately verified and a session is returned.
 *   · Link invite: email is self-entered with **no** ownership proof ⇒ goes through the existing email verification flow
 *     (unverified accounts cannot log in, `EMAIL_NOT_VERIFIED` in `login.ts`), verification email is enqueued in the same
 *     transaction, and **no session is returned**.
 *
 * ## Single failure reason for invalid tokens
 *
 * Token nonexistent / expired / revoked / used / superseded ⇒ `INVITATION_INVALID` (preview returns `valid: false`), indistinguishable.
 */
import { projectInvitation as C } from "@repo/contracts";
import type { z } from "zod";
import { checkPassword } from "../../domain/auth/password-policy";
import { newUserId } from "../../domain/auth/registration";
import { EMAIL_VERIFICATION_TTL_MS } from "../../domain/auth/email-verification";
import { UNKNOWN_DEVICE } from "../../domain/auth/device-fingerprint";
import { SESSION_TTL_MS, type SessionRecord } from "../../domain/auth/session-lifetime";
import {
  INVITED_ORG_ROLE,
  hashInvitationToken,
  isPlausibleEmail,
  normalizeInviteEmail,
} from "../../domain/project/project-invitation";
import type { EmailVerificationTokenCodec } from "../auth/email-verification-ports";
import { PasswordPolicyError } from "../auth/errors";
import { issueInvitationSession } from "../auth/issue-invitation-session";
import type { PasswordHasher, SessionTokenStore, TokenFactory } from "../auth/ports";
import type { ProvenanceWriter } from "../provenance/ports";
import { ProjectInvitationError } from "./project-invitation-errors";
import type { ProjectInvitationRepository } from "./project-invitation-ports";

type PreviewOut = z.infer<typeof C.operations.previewProjectInvitation.out>;
type AcceptOut = z.infer<typeof C.operations.acceptProjectInvitation.out>;
type ActivateOut = z.infer<typeof C.operations.activateProjectInvitation.out>;

const clock = (deps: { now?: () => Date }) => (deps.now ?? (() => new Date()))();

/* ───────────────────────── Preview (anonymous callable) ───────────────────────── */

export interface PreviewProjectInvitationDeps {
  readonly invitations: ProjectInvitationRepository;
  readonly now?: () => Date;
}

export async function previewProjectInvitation(
  deps: PreviewProjectInvitationDeps,
  input: { readonly token: string; /** Logged-in user when a session is present; null when anonymous. */ readonly viewerUserId: string | null },
): Promise<PreviewOut> {
  const invalid: PreviewOut = { valid: false, kind: null, projectName: null, inviterName: null, invitedEmail: null, nextStep: null };
  const found = await deps.invitations.lookup(hashInvitationToken(input.token), clock(deps), input.viewerUserId);
  if (!found.valid || found.kind === null) return invalid;

  let nextStep: NonNullable<PreviewOut["nextStep"]>;
  if (input.viewerUserId !== null) {
    const mismatch =
      found.kind === "email" &&
      (found.viewerEmail === null || normalizeInviteEmail(found.viewerEmail) !== found.invitedEmail);
    nextStep = mismatch ? "email_mismatch" : found.viewerIsProjectMember ? "already_member" : "accept";
  } else if (found.kind === "email") {
    nextStep = found.invitedEmailHasAccount ? "login" : "register";
  } else {
    nextStep = "login_or_register";
  }
  return {
    valid: true,
    ...(found.autoJoin ? { autoJoin: true } : {}),
    kind: found.kind,
    projectName: found.projectName,
    inviterName: found.inviterName,
    invitedEmail: found.kind === "email" ? found.invitedEmail : null,
    nextStep,
  };
}

/* ───────────────────────── Logged-in accept ───────────────────────── */

export interface AcceptProjectInvitationDeps {
  readonly invitations: ProjectInvitationRepository;
  readonly provenance?: ProvenanceWriter;
  readonly log?: (message: string, detail: Record<string, unknown>) => void;
  readonly now?: () => Date;
}

/** Audit: best-effort. Membership is already committed; audit write failure is logged without turning a successful join into a failure. */
async function auditJoin(
  deps: { provenance?: ProvenanceWriter; log?: (m: string, d: Record<string, unknown>) => void },
  input: { orgId: string; projectId: string; userId: string; joinedOrg: boolean },
): Promise<void> {
  if (deps.provenance === undefined) return;
  try {
    const orgId = input.orgId as Parameters<ProvenanceWriter["append"]>[0]["orgId"];
    if (input.joinedOrg) {
      await deps.provenance.append({
        orgId,
        type: "role-changed",
        actorId: input.userId,
        target: { kind: "membership", id: `${input.orgId}:${input.userId}` },
        detail: { op: "org-member-joined-via-project-invitation", orgRole: INVITED_ORG_ROLE, projectId: input.projectId },
      });
    }
    await deps.provenance.append({
      orgId,
      type: "role-changed",
      actorId: input.userId,
      target: { kind: "membership", id: `${input.projectId}:${input.userId}` },
      detail: { op: "project-invitation-accepted", containerKind: "general", role: "collaborator" },
    });
  } catch (err) {
    deps.log?.("project invitation audit failed", { projectId: input.projectId, err });
  }
}

export async function acceptProjectInvitation(
  deps: AcceptProjectInvitationDeps,
  input: { readonly token: string; readonly userId: string },
): Promise<AcceptOut> {
  const out = await deps.invitations.acceptLoggedIn({
    tokenHash: hashInvitationToken(input.token),
    now: clock(deps),
    userId: input.userId,
  });
  if (!out.ok) {
    switch (out.reason) {
      case "invalid":
        throw new ProjectInvitationError("INVITATION_INVALID");
      case "email-mismatch":
        throw new ProjectInvitationError("INVITATION_EMAIL_MISMATCH");
      case "archived":
        throw new ProjectInvitationError("PROJECT_ARCHIVED");
      case "quota":
        throw new ProjectInvitationError("SEAT_QUOTA_EXHAUSTED");
    }
  }
  if (!out.alreadyMember || out.joinedOrg) {
    await auditJoin(deps, { orgId: out.orgId, projectId: out.projectId, userId: input.userId, joinedOrg: out.joinedOrg });
  }
  return { projectId: out.projectId, orgId: out.orgId, joinedOrg: out.joinedOrg, alreadyMember: out.alreadyMember };
}

/* ───────────────────────── Anonymous activation (brand-new user) ───────────────────────── */

export interface ActivateProjectInvitationDeps {
  readonly invitations: ProjectInvitationRepository;
  readonly hasher: PasswordHasher;
  readonly sessions: SessionTokenStore;
  /** Session id factory. Same port as the login path—two id generators mean two predictability profiles. */
  readonly tokens: TokenFactory;
  /** Token encoder from the existing email-verification flow (used for verification emails on link invitations). */
  readonly verificationTokens: EmailVerificationTokenCodec;
  /** For link signups: the browser can finish sign-in only after opening the verification email. */
  readonly onVerificationPending?: (proof: string) => void;
  readonly provenance?: ProvenanceWriter;
  readonly log?: (message: string, detail: Record<string, unknown>) => void;
  readonly now?: () => Date;
}

export async function activateProjectInvitation(
  deps: ActivateProjectInvitationDeps,
  input: { readonly token: string; readonly name: string; readonly password: string; readonly email: string | null },
): Promise<ActivateOut> {
  const now = clock(deps);

  // Same `checkPassword` as registration / org activation; check before DB lookup so a weak password isn't collapsed into "invitation invalid".
  const rejection = checkPassword(input.password);
  if (rejection !== null) throw new PasswordPolicyError(rejection);

  // Self-entered email for link invitations. Ignored for email invitations (repo reads email from the invitation row). Record malformed shape now,
  // and only return EMAIL_INVALID if the repo says "email required" (instead of unconditionally—email invitations never inspect this field).
  const supplied = input.email === null ? "" : input.email.trim();
  const normalized = supplied === "" ? null : normalizeInviteEmail(supplied);
  const emailInvalid = normalized !== null && !isPlausibleEmail(normalized);
  const linkEmail = normalized !== null && !emailInvalid ? normalized : null;

  const userId = newUserId();
  const challengeId = deps.verificationTokens.newChallengeId();
  const result = await deps.invitations.activate({
    tokenHash: hashInvitationToken(input.token),
    now,
    userId,
    displayName: input.name,
    // Compute slow hash outside the transaction (hundreds of ms shouldn't hold the lock on the invitation row).
    passwordHash: await deps.hasher.hash(input.password),
    linkEmail,
    verification: {
      challengeId,
      tokenDigest: deps.verificationTokens.digest(deps.verificationTokens.tokenForChallenge(challengeId)),
      outboxId: `verify-${challengeId}`,
      expiresAt: new Date(now.getTime() + EMAIL_VERIFICATION_TTL_MS),
    },
  });

  if (!result.ok) {
    switch (result.reason) {
      case "invalid":
        throw new ProjectInvitationError("INVITATION_INVALID");
      case "login-required":
        throw new ProjectInvitationError("LOGIN_REQUIRED");
      case "email-required":
        throw new ProjectInvitationError(emailInvalid ? "EMAIL_INVALID" : "EMAIL_REQUIRED");
      case "archived":
        throw new ProjectInvitationError("PROJECT_ARCHIVED");
      case "quota":
        throw new ProjectInvitationError("SEAT_QUOTA_EXHAUSTED");
    }
  }

  await auditJoin(deps, { orgId: result.orgId, projectId: result.projectId, userId: result.userId, joinedOrg: true });

  if (!result.emailVerified) {
    // Link invitation: account is unverified and login is blocked until the verification email is clicked. Do not issue a session.
    deps.onVerificationPending?.(deps.verificationTokens.pendingProofForChallenge(challengeId));
    return {
      userId: result.userId,
      orgId: result.orgId,
      projectId: result.projectId,
      verificationRequired: true,
      sessionId: null,
      session: null,
    };
  }

  // Issue session **after** the transaction: sessions live in Redis while the transaction is in PostgreSQL; putting it inside isn't atomic
  // and would turn "Redis is down" into "membership wasn't created".
  const record: SessionRecord = {
    id: deps.tokens.sessionId(),
    userId: result.userId,
    currentOrgId: result.orgId,
    issuedAt: now.getTime(),
    expiresAt: now.getTime() + SESSION_TTL_MS,
    revokedAt: null,
    // Same F03 note as activate-org-member.ts: this path does not collect device context; fall back honestly instead of fabricating "Web".
    device: UNKNOWN_DEVICE,
    location: null,
    lastActiveAt: now.getTime(),
  };
  const session = await issueInvitationSession(deps.sessions, record);
  return {
    userId: result.userId,
    orgId: result.orgId,
    projectId: result.projectId,
    verificationRequired: false,
    sessionId: record.id,
    session,
  };
}
