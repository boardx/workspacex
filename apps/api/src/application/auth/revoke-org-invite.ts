/**
 * `RevokeOrgInvite` (#363) -- orchestration. Knows nothing of HTTP or PostgreSQL.
 *
 * Contract `org-admin.ts:357` already existed with zero controller hits; this feature wires it up.
 * Rule source: that contract line states verbatim "**revocation is idempotent**: revoking again
 * returns the same `revoked` state".
 *
 * ## Why that link becomes invalid immediately after revocation
 *
 * No token manipulation happens here. Activation step (3) verbatim requires `status = 'pending'`
 * (`pg-org-invite-repository.ts`, whose comment notes "admin revoked invite mid-activation ⇒ row
 * still exists, status became revoked ⇒ zero rows ⇒ step fails immediately (E7)").
 * ⇒ Flipping status is all revocation needs to do; also consuming the token would not invalidate
 *   any link sooner and would only add another check that must stay in sync with activation.
 */
import type { OrgId } from "../../domain/org-id";
import { OrgAdminError } from "./org-invite-errors";
import type { OrgInviteRepository } from "./org-invite-ports";

export interface RevokeOrgInviteDeps {
  readonly repo: OrgInviteRepository;
  readonly now?: () => Date;
}

export interface RevokeOrgInviteInputUc {
  readonly orgId: OrgId;
  readonly actorId: string;
  readonly actorOrgRole: string;
  readonly inviteId: string;
}

export interface RevokeOrgInviteOutput {
  readonly status: "revoked";
}

export async function revokeOrgInvite(
  deps: RevokeOrgInviteDeps,
  input: RevokeOrgInviteInputUc,
): Promise<RevokeOrgInviteOutput> {
  // 🔴 Authorize **before any DB lookup by inviteId** -- see the same comment in `resend-org-invite.ts`:
  //   anti-enumeration is about evaluation order, not similar-looking error codes.
  if (input.actorOrgRole !== "admin") throw new OrgAdminError("PROJECT_ROLE_INSUFFICIENT");

  const now = (deps.now ?? (() => new Date()))();

  const result = await deps.repo.revokeOrgInvite({
    orgId: input.orgId,
    inviteId: input.inviteId,
    actorId: input.actorId,
    now,
  });

  if (!result.ok) {
    if (result.reason === "not-found") throw new OrgAdminError("INVITE_NOT_FOUND");
    // `already-used`: the person has already joined. Revoking the invite does not kick them out
    // (that is `removeOrgMember`), so this is not an "idempotent success" but a state conflict.
    throw new OrgAdminError("VERSION_CHANGED");
  }

  return { status: result.status };
}
