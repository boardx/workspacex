/**
 * `listOrgInvites` (#363 delta) -- Invite list, read-only, **org admin only**.
 *
 * ⚠ Does **not** share the same authorization check as `listOrgMembers` -- delta §4 #1 ruling:
 *   invite lists are more sensitive than member lists (unaccepted invite emails), tightened to
 *   admin-only. `actorOrgRole` is passed in by the controller from the DB-backed session principal,
 *   never trusted from the request body.
 */
import { OrgAdminError } from "./org-invite-errors";
import type { OrgId } from "../../domain/org-id";
import type { OrgInviteListRow, OrgProfileRepository } from "./org-profile-ports";

export interface ListOrgInvitesDeps {
  readonly repo: OrgProfileRepository;
}

export interface ListOrgInvitesInput {
  readonly orgId: OrgId;
  readonly actorOrgRole: string;
}

export interface ListOrgInvitesOutput {
  readonly invites: readonly OrgInviteListRow[];
}

export async function listOrgInvites(
  deps: ListOrgInvitesDeps,
  input: ListOrgInvitesInput,
): Promise<ListOrgInvitesOutput> {
  if (input.actorOrgRole !== "admin") throw new OrgAdminError("PROJECT_ROLE_INSUFFICIENT");
  const invites = await deps.repo.listInvites(input.orgId);
  return { invites };
}
