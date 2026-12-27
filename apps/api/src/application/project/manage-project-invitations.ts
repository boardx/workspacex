/**
 * General project invitations (#4787) · Owner-side use cases: AIDT roster invite / batch email invite /
 * issue & reset invite link / list / resend / revoke.
 *
 * ## Who may act: project owner -- same gate as `addNonWorkshopMember`
 *
 * `authorizeNonWorkshopMember(…, "manage")`: container owner is allowed; collaborator ⇒ `PROJECT_ROLE_INSUFFICIENT`;
 * when the container has no owner, org lead/admin may act as the first one (built-in bypass of that gate);
 * everyone else ⇒ `ORG_ROLE_INSUFFICIENT` / `NO_PROJECT_ROLE`. Do not duplicate this check here (single source of truth).
 *
 * ## Email failures must be visible
 *
 * Create / resend persists the row (with `send_attempts` and `last_sent_at`) before calling
 * `TransactionalMailTransport`. On send failure ⇒ classify into `last_send_error` enum code, write
 * it back, and return it in the response (`outcome: "send_failed"`) -- the invite remains so the
 * owner can click "Resend" later. The adapter's `category` is used for classification only; raw exception text is never exposed.
 *
 * ## Plaintext tokens appear in only two places
 *
 * The email body (email invites) and `issueProjectInviteLink`'s response (link invites). Only
 * SHA-256 is stored in the DB, so: getting a new link invite requires resetting; resending an
 * email invite rotates the token (immediately invalidating the link in the previous email).
 */
import { projectInvitation as C } from "@repo/contracts";
import type { z } from "zod";
import {
  LIMITS,
  canResendIgnoringCooldown,
  classifySendError,
  deriveInvitationStatus,
  expiresAtFrom,
  hashInvitationToken,
  isPlausibleEmail,
  newInvitationId,
  newInvitationToken,
  normalizeInviteEmail,
  type InvitationSendError,
} from "../../domain/project/project-invitation";
import type { TransactionalMailTransport } from "../notifications/transactional-mail-ports";
import { TransactionalMailError } from "../notifications/transactional-mail-ports";
import { discloseDecided, isDisclosed } from "../security/permission-filter";
import { ProjectError } from "./errors";
import { authorizeNonWorkshopMember, type NonWorkshopMemberActor, type NonWorkshopMemberDeps } from "./list-non-workshop-member";
import { ProjectInvitationError } from "./project-invitation-errors";
import { buildInvitationMail, buildInviteUrl } from "./project-invitation-mail";
import type { InvitationMailContext, ProjectInvitationRepository } from "./project-invitation-ports";

export interface ManageProjectInvitationsDeps extends NonWorkshopMemberDeps {
  readonly invitations: ProjectInvitationRepository;
  readonly mail: TransactionalMailTransport;
  /** Lazy getter: throws when production config is missing, so it must not be read during DI wiring. */
  readonly appPublicUrl: () => string;
  readonly now?: () => Date;
  /** Test injection seam; defaults to CSPRNG in production. */
  readonly newToken?: () => string;
  readonly newId?: () => string;
}

type CreateOut = z.infer<typeof C.operations.createProjectInvitations.out>;
type ListOut = z.infer<typeof C.operations.listProjectInvitations.out>;
type ResendOut = z.infer<typeof C.operations.resendProjectInvitation.out>;
type LinkOut = z.infer<typeof C.operations.issueProjectInviteLink.out>;

const clock = (deps: { now?: () => Date }) => (deps.now ?? (() => new Date()))();

/**
 * Send one invitation email. Returns `null` if handed off to transport; otherwise a classified failure code.
 * Reading `appPublicUrl()`, building the body, and invoking transport are all inside one try block:
 * any throw turns into a visible failure code rather than a 500 after the invite row is already persisted.
 */
async function deliver(
  deps: ManageProjectInvitationsDeps,
  to: string,
  context: InvitationMailContext,
  token: string,
  expiresAt: Date,
): Promise<InvitationSendError | null> {
  try {
    const content = buildInvitationMail({
      projectName: context.projectName,
      inviterName: context.inviterName,
      appPublicUrl: deps.appPublicUrl(),
      token,
      expiresAt,
    });
    await deps.mail.send({ to, subject: content.subject, text: content.text });
    return null;
  } catch (e) {
    return classifySendError(e instanceof TransactionalMailError ? e.category : "unknown");
  }
}

async function gateForWrite(deps: ManageProjectInvitationsDeps, actor: NonWorkshopMemberActor) {
  const gate = await authorizeNonWorkshopMember(deps, actor, "manage");
  if (gate.container.status === "archived") throw new ProjectError("PROJECT_ARCHIVED");
  return gate;
}

/** Select existing organization members by ID. No email address or acceptance token is needed. */
export async function inviteAidtOrgMembers(
  deps: ManageProjectInvitationsDeps,
  input: NonWorkshopMemberActor & { readonly userIds: readonly string[] },
): Promise<z.infer<typeof C.operations.inviteAidtOrgMembers.out>> {
  const gate = await gateForWrite(deps, input);
  if (!gate.container.aidt) throw new ProjectError("PROJECT_ROLE_INSUFFICIENT");
  const result = await deps.invitations.prepareAidtOrgInvitations({
    orgId: input.orgId, projectId: input.projectId, invitedBy: input.actorId,
    userIds: [...new Set(input.userIds)], now: clock(deps),
  });
  if (!result.ok) {
    throw new ProjectError(result.reason === "archived" ? "PROJECT_ARCHIVED" : "PROJECT_ROLE_INSUFFICIENT");
  }
  return { invitations: result.items.map(({ userId, outcome }) => ({ userId, outcome })) };
}

/* ───────────────────────── Batch email invite ───────────────────────── */

export async function createProjectInvitations(
  deps: ManageProjectInvitationsDeps,
  input: NonWorkshopMemberActor & { readonly emails: readonly string[] },
): Promise<CreateOut> {
  const gate = await gateForWrite(deps, input);
  if (gate.container.aidt) throw new ProjectInvitationError("AIDT_MEMBER_SELECTION_REQUIRED");
  const now = clock(deps);
  const newToken = deps.newToken ?? newInvitationToken;
  const newId = deps.newId ?? newInvitationId;

  // Normalize + coarse format check + deduplicate (duplicate emails in one batch create only one row, each echoing the same result).
  const order = input.emails.map((raw) => ({ raw: raw.trim(), normalized: normalizeInviteEmail(raw) }));
  const fresh = new Map<string, { email: string; invitationId: string; token: string; tokenHash: string; expiresAt: Date }>();
  for (const o of order) {
    if (!isPlausibleEmail(o.normalized) || fresh.has(o.normalized)) continue;
    const token = newToken();
    fresh.set(o.normalized, {
      email: o.normalized,
      invitationId: newId(),
      token,
      tokenHash: hashInvitationToken(token),
      expiresAt: expiresAtFrom(now),
    });
  }

  const results = new Map<string, CreateOut["invitations"][number]>();
  if (fresh.size > 0) {
    const prepared = await deps.invitations.prepareEmailInvitations({
      orgId: input.orgId,
      projectId: input.projectId,
      invitedBy: input.actorId,
      now,
      dailyCap: LIMITS.dailyCapPerProject,
      items: [...fresh.values()].map(({ email, invitationId, tokenHash, expiresAt }) => ({ email, invitationId, tokenHash, expiresAt })),
    });
    if (!prepared.ok) throw new ProjectInvitationError("DAILY_CAP_REACHED");

    await Promise.all(
      prepared.items.map(async (item) => {
        const plan = fresh.get(item.email);
        if (item.outcome !== "created") {
          results.set(item.email, { email: item.email, invitationId: item.invitationId, outcome: item.outcome, lastSendError: null });
          return;
        }
        if (plan === undefined) return; // Repository only returns emails we submitted; unreachable.
        const error = await deliver(deps, item.email, prepared.context, plan.token, plan.expiresAt);
        if (error !== null) {
          // A writeback failure must not mask the fact that the email failed to send: let it throw (500 beats silently dropping the signal).
          await deps.invitations.recordSendFailure({ orgId: input.orgId, invitationId: item.invitationId, error });
        }
        results.set(item.email, {
          email: item.email,
          invitationId: item.invitationId,
          outcome: error === null ? "sent" : "send_failed",
          lastSendError: error,
        });
      }),
    );
  }

  return {
    invitations: order.map((o) => {
      const hit = results.get(o.normalized);
      if (hit !== undefined) return { ...hit, email: o.raw };
      return { email: o.raw, invitationId: null, outcome: "invalid_email" as const, lastSendError: null };
    }),
  };
}

/* ───────────────────────── Invite link ───────────────────────── */

export async function issueProjectInviteLink(
  deps: ManageProjectInvitationsDeps,
  input: NonWorkshopMemberActor,
): Promise<LinkOut> {
  await gateForWrite(deps, input);
  const now = clock(deps);
  // Read public URL first: fail before persisting if misconfigured, rather than issuing an unreachable link.
  const appPublicUrl = deps.appPublicUrl();
  const token = (deps.newToken ?? newInvitationToken)();
  const invitationId = (deps.newId ?? newInvitationId)();
  const expiresAt = expiresAtFrom(now);

  const out = await deps.invitations.issueLink({
    orgId: input.orgId,
    projectId: input.projectId,
    invitedBy: input.actorId,
    now,
    dailyCap: LIMITS.dailyCapPerProject,
    invitationId,
    tokenHash: hashInvitationToken(token),
    expiresAt,
  });
  if (!out.ok) throw new ProjectInvitationError("DAILY_CAP_REACHED");
  return {
    invitationId,
    inviteUrl: buildInviteUrl(appPublicUrl, token),
    expiresAt: expiresAt.toISOString(),
    replacedInvitationId: out.replacedInvitationId,
  };
}

/* ───────────────────────── List ───────────────────────── */

export async function listProjectInvitations(
  deps: ManageProjectInvitationsDeps,
  input: NonWorkshopMemberActor,
): Promise<ListOut> {
  const gate = await authorizeNonWorkshopMember(deps, input, "manage");
  const now = clock(deps);
  const guarded = await deps.invitations.list(input.orgId, input.projectId);
  const d = discloseDecided(guarded, gate.decision);
  // Already threw by reason above, so this branch is theoretically unreachable; deny rather than allow if reached.
  if (!isDisclosed(d)) throw new ProjectError("NO_PROJECT_ROLE");
  return {
    invitations: d.payload.map((row) => ({
      invitationId: row.invitationId,
      kind: row.kind,
      email: row.email,
      role: row.role,
      status: deriveInvitationStatus({ status: row.status, expiresAt: row.expiresAt }, now),
      expiresAt: row.expiresAt.toISOString(),
      createdAt: row.createdAt.toISOString(),
      invitedByName: row.invitedByName,
      lastSentAt: row.lastSentAt === null ? null : row.lastSentAt.toISOString(),
      sendAttempts: row.sendAttempts,
      lastSendError: row.lastSendError,
      canResend: !gate.container.aidt && canResendIgnoringCooldown(
        { kind: row.kind, status: row.status, expiresAt: row.expiresAt, sendAttempts: row.sendAttempts, lastSentAt: row.lastSentAt },
        now,
      ),
    })),
  };
}

/* ───────────────────────── Resend ───────────────────────── */

export async function resendProjectInvitation(
  deps: ManageProjectInvitationsDeps,
  input: NonWorkshopMemberActor & { readonly invitationId: string },
): Promise<ResendOut> {
  const gate = await gateForWrite(deps, input);
  if (gate.container.aidt) throw new ProjectInvitationError("INVITATION_NOT_RESENDABLE");
  const now = clock(deps);
  const token = (deps.newToken ?? newInvitationToken)();

  const prepared = await deps.invitations.prepareResend({
    orgId: input.orgId,
    projectId: input.projectId,
    invitationId: input.invitationId,
    actorId: input.actorId,
    now,
    newTokenHash: hashInvitationToken(token),
  });
  if (!prepared.ok) {
    switch (prepared.reason) {
      case "not-found":
        throw new ProjectInvitationError("INVITATION_NOT_FOUND");
      case "not-resendable":
        throw new ProjectInvitationError("INVITATION_NOT_RESENDABLE");
      case "expired":
        throw new ProjectInvitationError("INVITATION_EXPIRED");
      case "too-soon":
        throw new ProjectInvitationError("RESEND_TOO_SOON", Math.ceil((prepared.retryAfterMs ?? 0) / 1000));
      case "limit-reached":
        throw new ProjectInvitationError("RESEND_LIMIT_REACHED");
    }
  }

  const error = await deliver(deps, prepared.email, prepared.context, token, prepared.expiresAt);
  if (error !== null) {
    await deps.invitations.recordSendFailure({ orgId: input.orgId, invitationId: input.invitationId, error });
  }
  return {
    invitationId: input.invitationId,
    outcome: error === null ? "sent" : "send_failed",
    lastSendError: error,
    sendAttempts: prepared.sendAttempts,
    lastSentAt: prepared.lastSentAt.toISOString(),
    remainingSends: Math.max(0, LIMITS.maxSendsPerInvitation - prepared.sendAttempts),
  };
}

/* ───────────────────────── Revoke ───────────────────────── */

export async function revokeProjectInvitation(
  deps: ManageProjectInvitationsDeps,
  input: NonWorkshopMemberActor & { readonly invitationId: string },
): Promise<{ invitationId: string; status: "revoked" }> {
  // Revoke is not blocked by archive: pending invites on an archived project are precisely what should be retracted.
  await authorizeNonWorkshopMember(deps, input, "manage");
  const out = await deps.invitations.revoke({ orgId: input.orgId, projectId: input.projectId, invitationId: input.invitationId });
  if (out === "not-found") throw new ProjectInvitationError("INVITATION_NOT_FOUND");
  if (out === "already-accepted") throw new ProjectInvitationError("INVITATION_ALREADY_ACCEPTED");
  return { invitationId: input.invitationId, status: "revoked" };
}
