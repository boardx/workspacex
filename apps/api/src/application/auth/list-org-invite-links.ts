/**
 * `ListOrgInviteLinks` -- list invite links, org admin only (same narrowed access as `listOrgInvites`).
 * Never includes tokens: plaintext does not exist in DB, and hashes never leave the repository (see port comment).
 */
import type { OrgId } from "../../domain/org-id";
import { OrgAdminError } from "./org-invite-errors";
import type { OrgInviteLinkRepository, OrgInviteLinkRow } from "./org-invite-link-ports";

export interface ListOrgInviteLinksDeps {
  readonly repo: OrgInviteLinkRepository;
  readonly now?: () => Date;
}

export async function listOrgInviteLinks(
  deps: ListOrgInviteLinksDeps,
  input: { readonly orgId: OrgId; readonly actorOrgRole: string },
): Promise<OrgInviteLinkRow[]> {
  if (input.actorOrgRole !== "admin") throw new OrgAdminError("PROJECT_ROLE_INSUFFICIENT");
  return deps.repo.list(input.orgId, (deps.now ?? (() => new Date()))());
}
