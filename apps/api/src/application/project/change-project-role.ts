/**
 * UC-P9 `changeProjectRole`.
 *
 * ⚠ **Effective timing is part of the contract** (Q-4③ ruling): never cache decisions across
 * requests, only within a single request (`authorizeBatch` exists specifically to make this
 * affordable). This function therefore **writes no cross-request cache** -- `authorizeManageMembers`
 * and every subsequent `authorize()` read the live `project_memberships` row, so the very next
 * request observes the new role written by this `UPDATE`.
 * `tests/project/role-change-effective-next-request.test.ts` asserts this by making independent
 * authorization calls before and after the change (without reusing `PermissionDecision`) and
 * verifying the second reflects the new role -- asserting only "change succeeded" would miss
 * hidden caching.
 *
 * ⚠ One person has exactly one role per project (primary key `(userId, projectId)`), so this is
 * "change", not "add" -- there is no "create if missing" branch; the target row must already exist.
 */
import type { OrgId } from "../../domain/org-id";
import type { ProjectRole } from "../../domain/identity/roles";
import type { IdentityRepository } from "../identity/ports";
import type { ProvenanceWriter } from "../provenance/ports";
import { authorizeManageMembers } from "./member-authorization";
import { ProjectError } from "./errors";
import type { ProjectMembershipRepository } from "./member-ports";

export interface ChangeProjectRoleDeps {
  readonly identity: IdentityRepository;
  readonly members: ProjectMembershipRepository;
  readonly provenance: ProvenanceWriter;
}

export interface ChangeProjectRoleInput {
  readonly actorId: string;
  readonly orgId: OrgId;
  readonly projectId: string;
  readonly userId: string;
  readonly projectRole: ProjectRole;
  readonly isHost: boolean;
}

export interface ChangeProjectRoleOutput {
  readonly projectId: string;
  readonly userId: string;
  readonly projectRole: ProjectRole;
  readonly isHost: boolean;
  readonly provenanceEventId: string;
}

export async function changeProjectRole(
  deps: ChangeProjectRoleDeps,
  input: ChangeProjectRoleInput,
): Promise<ChangeProjectRoleOutput> {
  await authorizeManageMembers(deps.identity, {
    actorId: input.actorId,
    orgId: input.orgId,
    projectId: input.projectId,
  });

  const outcome = await deps.members.changeRole({
    orgId: input.orgId,
    projectId: input.projectId,
    userId: input.userId,
    projectRole: input.projectRole,
    isHost: input.isHost,
  });

  switch (outcome.kind) {
    case "not-found":
      // Same precedent as `addProjectMember`/`archiveProject`: nonexistent container and "person is
      // not a member of this project" are indistinguishable and share one code to avoid leaking existence.
      throw new ProjectError("ORG_ROLE_INSUFFICIENT");
    case "archived":
      throw new ProjectError("PROJECT_ARCHIVED");
    case "changed":
      break;
  }

  const provenanceEventId = await deps.provenance.append({
    orgId: input.orgId,
    type: "role-changed",
    actorId: input.actorId,
    target: { kind: "membership", id: `${input.projectId}:${input.userId}` },
    detail: { op: "role-changed", projectRole: input.projectRole, isHost: input.isHost },
  });

  return {
    projectId: input.projectId,
    userId: input.userId,
    projectRole: input.projectRole,
    isHost: input.isHost,
    provenanceEventId,
  };
}
