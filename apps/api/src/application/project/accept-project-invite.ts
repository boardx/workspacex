/**
 * `AcceptProjectInvite` (Project Hub R2, direct user request 2026-09-27) -- a logged-in org member
 * adds themselves to a project using a project invite link.
 *
 * ## Why one use case instead of two steps
 *
 * Previously "token -> membership row" was split in two: F15 `consumeInviteLink` only exchanged a
 * token for a grant without persisting a membership row (its header: "who uses it to create what
 * is the next feature's job"); F125 `addProjectMember(subject: inviteToken)` required the token
 * to **already** be consumed (`used_by IS NOT NULL`) and required the caller to be a facilitator
 * who can manage members. As a result, a regular member holding a link had no way to join the
 * project -- "projects are invite-only containers" existed in the contract but was unusable in
 * the product. This use case joins both halves: consume + insert row, called by the invitee.
 *
 * ## Check order
 *
 *   1. Caller must already be a member of this org (`NO_ORG_MEMBERSHIP`) -- project-level invites
 *      must not implicitly grant org membership; that belongs to UC-1.6 org invites.
 *   2. `consumeInviteLink`: one-time / revoked / expired / nonexistent are decided by F15's single
 *      WHERE clause; not re-evaluated here.
 *   3. Token's org != principal's org ⇒ `INVITE_NOT_FOUND` (do not leak whether another org has this link).
 *   4. `members.addMember`: `already-member` is **not an error** (idempotent, `alreadyMember: true`);
 *      `archived` ⇒ `FORBIDDEN`; `not-found` (project gone) ⇒ `INVITE_NOT_FOUND`.
 *
 * ⚠ Known trade-off: a one-time link is already marked `used_by` in step 2; if step 4 fails
 *   (project archived), the link is not rolled back to unused -- the two steps run in separate
 *   transactions (each repository manages its own). Archived projects shouldn't issue links anyway;
 *   the cost of this path is "facilitator re-issues a link", not corrupted data.
 */
import { consumeInviteLink } from "../auth/consume-invite-link";
import type { InviteLinkRepository } from "../auth/invite-link-ports";
import { OrgAdminError } from "../auth/org-invite-errors";
import type { IdentityRepository } from "../identity/ports";
import type { OrgId } from "../../domain/org-id";
import type { ProjectRole } from "../../domain/identity/roles";
import type { ProjectMembershipRepository } from "./member-ports";

export interface AcceptProjectInviteDeps {
  readonly links: InviteLinkRepository;
  readonly members: ProjectMembershipRepository;
  readonly identity: IdentityRepository;
  readonly now?: () => Date;
}

export interface AcceptProjectInviteInput {
  readonly userId: string;
  readonly orgId: OrgId;
  /** `null` / empty string = no token in request; `consumeInviteLink` rejects it as `LINK_TOKEN_REQUIRED`. */
  readonly token: string | null;
}

export interface AcceptProjectInviteOutput {
  readonly projectId: string;
  readonly projectRole: ProjectRole;
  readonly groupId: string | null;
  readonly alreadyMember: boolean;
}

export async function acceptProjectInvite(
  deps: AcceptProjectInviteDeps,
  input: AcceptProjectInviteInput,
): Promise<AcceptProjectInviteOutput> {
  const orgMembership = await deps.identity.findOrgMembership(input.userId, input.orgId);
  if (orgMembership === null) throw new OrgAdminError("NO_ORG_MEMBERSHIP");

  const grant = await consumeInviteLink(
    { repo: deps.links, now: deps.now },
    { token: input.token, principalId: input.userId },
  );
  if (grant.orgId !== input.orgId) throw new OrgAdminError("INVITE_NOT_FOUND");

  const outcome = await deps.members.addMember({
    orgId: input.orgId,
    projectId: grant.projectId,
    userId: input.userId,
    projectRole: grant.projectRole,
    isHost: false,
    groupId: grant.groupId,
  });

  switch (outcome.kind) {
    case "added":
      return { projectId: grant.projectId, projectRole: grant.projectRole, groupId: grant.groupId, alreadyMember: false };
    case "already-member":
      return { projectId: grant.projectId, projectRole: grant.projectRole, groupId: grant.groupId, alreadyMember: true };
    case "archived":
      throw new OrgAdminError("FORBIDDEN");
    case "not-found":
      throw new OrgAdminError("INVITE_NOT_FOUND");
  }
}
