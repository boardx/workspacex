/**
 * `RevokeOrgInviteLink` -- manual revocation (Decision ①). Idempotent; pending-review links can
 * also be revoked. Once status flips, the activation path's `status = 'active'` check fails
 * immediately -- no need to touch token rows (same reasoning as `revokeOrgInvite` not touching
 * `org_invite_tokens`).
 */
import type { OrgId } from "../../domain/org-id";
import { OrgAdminError } from "./org-invite-errors";
import type { OrgInviteLinkRepository } from "./org-invite-link-ports";

export interface RevokeOrgInviteLinkDeps {
  readonly repo: OrgInviteLinkRepository;
  readonly now?: () => Date;
}

export async function revokeOrgInviteLink(
  deps: RevokeOrgInviteLinkDeps,
  input: { readonly orgId: OrgId; readonly actorOrgRole: string; readonly linkId: string },
): Promise<{ readonly status: "revoked" }> {
  if (input.actorOrgRole !== "admin") throw new OrgAdminError("PROJECT_ROLE_INSUFFICIENT");
  const result = await deps.repo.revoke({
    orgId: input.orgId,
    linkId: input.linkId,
    now: (deps.now ?? (() => new Date()))(),
  });
  if (!result.ok) throw new OrgAdminError("INVITE_NOT_FOUND");
  return { status: result.status };
}
