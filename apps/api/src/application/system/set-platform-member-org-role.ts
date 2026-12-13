/**
 * `SetPlatformMemberOrgRole` (member-role-management delta, platform level) -- orchestration.
 *
 * Differs from org-level `auth/set-org-member-role.ts` **only in authorization surface**
 * (platform superuser, checked in the guard) and the precondition that "target org must be a
 * manageable formal org"; persistence and the "last admin" check go through the same
 * `OrgMemberRepository.changeRole`.
 *
 * ⚠ Both `isManagedOrg === false` and "member row does not exist" collapse into
 *   `MEMBER_NOT_FOUND`: local orgs are "invisible to everyone else, including platform ops"
 *   (identity F16), and a dedicated code would leak their existence.
 *
 * Audit: written to the **target org's** provenance (`orgId` is the target org), with
 * `detail.layer = "organization"` matching the org-level shape plus `via: "platform"` -- so the
 * org's admins can see in audit logs that this change was made outside the org. `actorId` is the
 * superuser's own userId, not a synthetic system identity.
 */
import type { OrgId } from "../../domain/org-id";
import type { OrgRoleValue } from "../../domain/auth/org-role-change";
import type { OrgMemberRepository } from "../auth/org-member-ports";
import type { ProvenanceWriter } from "../provenance/ports";
import type { PlatformMemberRepository } from "./platform-member-ports";
import { PlatformMembersError } from "./platform-members-errors";

export interface SetPlatformMemberOrgRoleDeps {
  readonly platform: PlatformMemberRepository;
  readonly members: OrgMemberRepository;
  readonly provenance: ProvenanceWriter;
}

export interface SetPlatformMemberOrgRoleInput {
  readonly actorId: string;
  readonly orgId: OrgId;
  readonly userId: string;
  readonly orgRole: OrgRoleValue;
}

export interface SetPlatformMemberOrgRoleOutput {
  readonly userId: string;
  readonly orgId: string;
  readonly orgRole: OrgRoleValue;
  readonly previousOrgRole: OrgRoleValue;
}

export async function setPlatformMemberOrgRole(
  deps: SetPlatformMemberOrgRoleDeps,
  input: SetPlatformMemberOrgRoleInput,
): Promise<SetPlatformMemberOrgRoleOutput> {
  if (!(await deps.platform.isManagedOrg(input.orgId))) throw new PlatformMembersError("MEMBER_NOT_FOUND");

  const result = await deps.members.changeRole(input.orgId, input.userId, input.orgRole);
  if (!result.ok) {
    throw new PlatformMembersError(result.reason === "not-found" ? "MEMBER_NOT_FOUND" : "LAST_ADMIN");
  }

  if (result.changed) {
    await deps.provenance.append({
      orgId: input.orgId,
      type: "role-changed",
      actorId: input.actorId,
      target: { kind: "membership", id: `${input.orgId}:${input.userId}` },
      detail: {
        layer: "organization",
        via: "platform",
        userId: input.userId,
        from: result.previousOrgRole,
        to: input.orgRole,
      },
    });
  }

  return {
    userId: input.userId,
    orgId: input.orgId,
    orgRole: input.orgRole,
    previousOrgRole: result.previousOrgRole,
  };
}
