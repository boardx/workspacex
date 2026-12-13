/**
 * `listOrgMembers` (#363 delta) -- Member list, read-only.
 *
 * ⚠ Same handling as `listTeams`: **does not require `actorOrgRole === "admin"`** -- per delta §2,
 *   seeing who is in the org is not a sensitive operation. The caller already verified org membership
 *   at the controller layer (`requireAdminRole`, which actually only checks membership); not repeated here.
 */
import type { OrgId } from "../../domain/org-id";
import type { OrgMemberListRow, OrgProfileRepository } from "./org-profile-ports";

export interface ListOrgMembersDeps {
  readonly repo: OrgProfileRepository;
}

export interface ListOrgMembersInput {
  readonly orgId: OrgId;
}

export interface ListOrgMembersOutput {
  readonly members: readonly OrgMemberListRow[];
}

export async function listOrgMembers(
  deps: ListOrgMembersDeps,
  input: ListOrgMembersInput,
): Promise<ListOrgMembersOutput> {
  const members = await deps.repo.listMembers(input.orgId);
  return { members };
}
