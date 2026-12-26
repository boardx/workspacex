/**
 * Project Hub B3-T5 (#4499) `removeNonWorkshopMember` -- remove a member from a research / user-insight project.
 *
 * Same gate as add (`manage`). Idempotent: not on the roster ⇒ success, `removed: false`, no audit
 * write (no state change). Archived: the F124 DELETE policy attaches `USING` and silently affects
 * 0 rows on denial -- so explicitly read `container.status` before deleting (same DELETE handling
 * as in `pg-project-membership-repository.ts` header), otherwise "archived" and "was not present"
 * would both look like `absent`.
 */
import type { ProvenanceWriter } from "../provenance/ports";
import { ProjectError } from "./errors";
import { authorizeNonWorkshopMember, type NonWorkshopMemberActor, type NonWorkshopMemberDeps } from "./list-non-workshop-member";

export interface RemoveNonWorkshopMemberDeps extends NonWorkshopMemberDeps {
  readonly provenance: ProvenanceWriter;
}

export interface RemoveNonWorkshopMemberInput extends NonWorkshopMemberActor {
  readonly userId: string;
}

export interface RemoveNonWorkshopMemberOutput {
  readonly projectId: string;
  readonly userId: string;
  readonly removed: boolean;
  readonly provenanceEventId: string | null;
}

export async function removeNonWorkshopMember(
  deps: RemoveNonWorkshopMemberDeps,
  input: RemoveNonWorkshopMemberInput,
): Promise<RemoveNonWorkshopMemberOutput> {
  const gate = await authorizeNonWorkshopMember(deps, input, "manage");
  if (gate.container.status === "archived") throw new ProjectError("PROJECT_ARCHIVED");
  if (gate.container.aidt) {
    const target = await deps.members.findStanding(input.orgId, input.projectId, gate.container.kind, input.userId);
    if (target.memberRole === "owner" || (target.aidtAdmin && !gate.owner)) {
      throw new ProjectError("PROJECT_ROLE_INSUFFICIENT");
    }
  }

  const outcome = await deps.members.removeMember({
    actorId: input.actorId,
    aidt: !!gate.container.aidt,
    orgId: input.orgId,
    projectId: input.projectId,
    kind: gate.container.kind,
    userId: input.userId,
  });
  if (outcome === "last-owner" || outcome === "forbidden") throw new ProjectError("PROJECT_ROLE_INSUFFICIENT");
  if (outcome === "absent") {
    return { projectId: input.projectId, userId: input.userId, removed: false, provenanceEventId: null };
  }

  const provenanceEventId = await deps.provenance.append({
    orgId: input.orgId,
    type: "role-changed",
    actorId: input.actorId,
    target: { kind: "membership", id: `${input.projectId}:${input.userId}` },
    detail: { op: "non-workshop-member-removed", containerKind: gate.container.kind },
  });
  return { projectId: input.projectId, userId: input.userId, removed: true, provenanceEventId };
}
