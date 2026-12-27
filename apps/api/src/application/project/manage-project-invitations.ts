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
import type { InvitationMailContext, PreparedEmailItem, ProjectInvitationRepository } from "./project-invitation-ports";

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
  aidt = false,
): Promise<InvitationSendError | null> {
  try {
    const content = buildInvitationMail({
      projectName: context.projectName,
      inviterName: context.inviterName,
      appPublicUrl: deps.appPublicUrl(),
      token,
      expiresAt,
      aidt,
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

/** Keep plaintext tokens in memory until the transaction has committed. */
function emailBatch(deps: ManageProjectInvitationsDeps, actor: NonWorkshopMemberActor, now: Date, aidt: boolean) {
  const tokens = new Map<string, { email: string; token: string }>();
  const expiresAt = expiresAtFrom(now);
  function planEmail(email: string) {
    const token = (deps.newToken ?? newInvitationToken)();
    const invitationId = (deps.newId ?? newInvitationId)();
    tokens.set(invitationId, { email, token });
    return { email, invitationId, tokenHash: hashInvitationToken(token), expiresAt };
  }

  async function send(item: PreparedEmailItem, context: InvitationMailContext): Promise<CreateOut["invitations"][number]> {
    const { email, invitationId, outcome } = item;
    if (outcome !== "created") return { email, invitationId, outcome, lastSendError: null };
    const plan = tokens.get(invitationId);
    if (!plan || plan.email !== email) throw new Error("Missing prepared invitation");
    const error = await deliver(deps, email, context, plan.token, expiresAt, aidt);
    if (error !== null) {
      await deps.invitations.recordSendFailure({ orgId: actor.orgId, invitationId: item.invitationId, error });
    }
    return { email, invitationId, outcome: error === null ? "sent" : "send_failed", lastSendError: error };
  }
  return { planEmail, send };
}

/** An AIDT owner/admin selects existing organization members by ID, including accounts without email. */
export async function inviteAidtOrgMembers(
  deps: ManageProjectInvitationsDeps,
  input: NonWorkshopMemberActor & { readonly userIds: readonly string[] },
): Promise<z.infer<typeof C.operations.inviteAidtOrgMembers.out>> {
  const gate = await gateForWrite(deps, input);
  if (!gate.container.aidt) throw new ProjectError("PROJECT_ROLE_INSUFFICIENT");
  const now = clock(deps);
  const batch = emailBatch(deps, input, now, true);
  const prepared = await deps.invitations.prepareAidtOrgInvitations({
    orgId: input.orgId, projectId: input.projectId, invitedBy: input.actorId,
    userIds: [...new Set(input.userIds)], now, dailyCap: LIMITS.dailyCapPerProject, planEmail: batch.planEmail,
  });
  if (!prepared.ok) {
    if (prepared.reason === "daily-cap") throw new ProjectInvitationError("DAILY_CAP_REACHED");
    throw new ProjectError(prepared.reason === "archived" ? "PROJECT_ARCHIVED" : "PROJECT_ROLE_INSUFFICIENT");
  }
  const invitations = await Promise.all(prepared.items.map(async (item) => ({
    userId: item.userId,
    outcome: item.outcome === "email" ? (await batch.send(item.invitation, prepared.context)).outcome : item.outcome,
  })));
  return { invitations };
}

/* ───────────────────────── Batch email invite ───────────────────────── */

export async function createProjectInvitations(
  deps: ManageProjectInvitationsDeps,
  input: NonWorkshopMemberActor & { readonly emails: readonly string[] },
): Promise<CreateOut> {
  const gate = await gateForWrite(deps, input);
  const now = clock(deps);
  const batch = emailBatch(deps, input, now, !!gate.container.aidt);
  const order = input.emails.map((raw) => ({ raw: raw.trim(), normalized: normalizeInviteEmail(raw) }));
  const emails = [...new Set(order.map(o => o.normalized).filter(isPlausibleEmail))];
  const results = new Map<string, CreateOut["invitations"][number]>();
  if (emails.length > 0) {
    const prepared = await deps.invitations.prepareEmailInvitations({
      orgId: input.orgId, projectId: input.projectId, invitedBy: input.actorId,
      now, dailyCap: LIMITS.dailyCapPerProject, items: emails.map(batch.planEmail),
    });
    if (!prepared.ok) throw new ProjectInvitationError("DAILY_CAP_REACHED");
    await Promise.all(prepared.items.map(async item => {
      results.set(item.email, await batch.send(item, prepared.context));
    }));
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
      canResend: canResendIgnoringCooldown(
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

  const error = await deliver(deps, prepared.email, prepared.context, token, prepared.expiresAt, gate.container.aidt);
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
