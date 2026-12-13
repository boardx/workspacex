/**
 * `SetOrgMemberRole` (member-role-management delta, org-level) -- Orchestration.
 *
 * Authorization mirrors `removeOrgMember`: the caller must be an admin of **this org** (the controller
 * already verified membership and read `actorOrgRole`; this checks admin again so neither relies on a
 * broader check). The "can change" rule (last admin protection) lives in domain `decideOrgRoleChange` and
 * is enforced transactionally by the repository; this file only maps error codes and records audit logs.
 *
 * Audit: on success (including idempotent replay), emits `role-changed` (`target = membership`,
 * `id = ${orgId}:${userId}`, matching `change-project-role.ts`'s `${projectId}:${userId}`), with `detail`
 * carrying before/after values and `layer: "organization"` -- `role-changed` is shared between org and
 * project roles (verbatim contract enum comment), so without `layer` one cannot tell which layer changed.
 */
import type { OrgId } from "../../domain/org-id";
import type { OrgRoleValue } from "../../domain/auth/org-role-change";
import { OrgAdminError } from "./org-invite-errors";
import type { OrgMemberRepository } from "./org-member-ports";
import type { ProvenanceWriter } from "../provenance/ports";

export interface SetOrgMemberRoleDeps {
  readonly repo: OrgMemberRepository;
  readonly provenance: ProvenanceWriter;
}

export interface SetOrgMemberRoleInput {
  readonly orgId: OrgId;
  readonly actorId: string;
  readonly actorOrgRole: string;
  readonly userId: string;
  readonly orgRole: OrgRoleValue;
}

export interface SetOrgMemberRoleOutput {
  readonly userId: string;
  readonly orgRole: OrgRoleValue;
  readonly previousOrgRole: OrgRoleValue;
}

export async function setOrgMemberRole(
  deps: SetOrgMemberRoleDeps,
  input: SetOrgMemberRoleInput,
): Promise<SetOrgMemberRoleOutput> {
  if (input.actorOrgRole !== "admin" || input.actorId === input.userId) throw new OrgAdminError("PROJECT_ROLE_INSUFFICIENT");

  const result = await deps.repo.changeRole(input.orgId, input.userId, input.orgRole);
  if (!result.ok) {
    throw new OrgAdminError(result.reason === "not-found" ? "MEMBER_NOT_FOUND" : "LAST_ADMIN");
  }

  if (result.changed) {
    await deps.provenance.append({
      orgId: input.orgId,
      type: "role-changed",
      actorId: input.actorId,
      target: { kind: "membership", id: `${input.orgId}:${input.userId}` },
      detail: {
        layer: "organization",
        userId: input.userId,
        from: result.previousOrgRole,
        to: input.orgRole,
        self: false,
      },
    });
  }

  return { userId: input.userId, orgRole: input.orgRole, previousOrgRole: result.previousOrgRole };
}
