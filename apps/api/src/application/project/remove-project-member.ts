/**
 * UC-P9 `removeProjectMember`.
 *
 * ⚠ Removes only the **membership**, never any content -- no conflict with Q-9 ("no project deletion").
 * ⚠ "Removing the last facilitator / last `isHost`" is **undecided** (uc-00-3 E6; `isHost` is an unconstrained boolean
 *   in the DB) -> this operation defines **no failure code** for it and does not block this case on its own.
 */
import type { OrgId } from "../../domain/org-id";
import type { IdentityRepository } from "../identity/ports";
import type { ProvenanceWriter } from "../provenance/ports";
import { authorizeManageMembers } from "./member-authorization";
import { ProjectError } from "./errors";
import type { ProjectMembershipRepository } from "./member-ports";

export interface RemoveProjectMemberDeps {
  readonly identity: IdentityRepository;
  readonly members: ProjectMembershipRepository;
  readonly provenance: ProvenanceWriter;
}

export interface RemoveProjectMemberInput {
  readonly actorId: string;
  readonly orgId: OrgId;
  readonly projectId: string;
  readonly userId: string;
}

export interface RemoveProjectMemberOutput {
  readonly projectId: string;
  readonly userId: string;
  readonly provenanceEventId: string;
}

export async function removeProjectMember(
  deps: RemoveProjectMemberDeps,
  input: RemoveProjectMemberInput,
): Promise<RemoveProjectMemberOutput> {
  await authorizeManageMembers(deps.identity, {
    actorId: input.actorId,
    orgId: input.orgId,
    projectId: input.projectId,
  });

  const outcome = await deps.members.removeMember({
    orgId: input.orgId,
    projectId: input.projectId,
    userId: input.userId,
  });

  switch (outcome.kind) {
    case "not-found":
      throw new ProjectError("ORG_ROLE_INSUFFICIENT");
    case "archived":
      throw new ProjectError("PROJECT_ARCHIVED");
    case "removed":
      break;
  }

  const provenanceEventId = await deps.provenance.append({
    orgId: input.orgId,
    type: "role-changed",
    actorId: input.actorId,
    target: { kind: "membership", id: `${input.projectId}:${input.userId}` },
    detail: { op: "member-removed" },
  });

  return {
    projectId: input.projectId,
    userId: input.userId,
    provenanceEventId,
  };
}
