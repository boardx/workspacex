/**
 * Project Hub B3-T5 (#4499) `addNonWorkshopMember` -- adds an org member to a research project /
 * user insight project, or updates their tier.
 *
 * Gate: `authorizeNonWorkshopMember(…, "manage")` (owner; when no owner exists, org lead/admin may
 * add the first one). Target must be an org member ⇒ otherwise `ORG_ROLE_INSUFFICIENT` (contract
 * header: no new code added for this).
 * Archived: reads `container.status` first (use-case projection), with F124 policy as DB fallback
 * on write (repository translates to `archived`).
 * Audit: `role-changed` / `membership` (composite id `${projectId}:${userId}`), same as `add-project-member.ts`.
 * Notification (#4787): **best-effort** notification to the added user (`notifier`, in-app + email) --
 * failures are logged only and never fail an already-persisted addition. Self-addition does not notify.
 *
 * ⚠ The org-member gate here is not relaxed: non-org-member targets still get `ORG_ROLE_INSUFFICIENT`.
 *   The path for "not yet an org member" is email invitation / invite link (`accept-project-invitation.ts`).
 */
import type { ProvenanceWriter } from "../provenance/ports";
import { ProjectError } from "./errors";
import { authorizeNonWorkshopMember, type NonWorkshopMemberActor, type NonWorkshopMemberDeps } from "./list-non-workshop-member";
import type { NonWorkshopMemberRole } from "./non-workshop-member-ports";
import type { ProjectMemberAddedNotifier } from "./project-invitation-ports";

export interface AddNonWorkshopMemberDeps extends NonWorkshopMemberDeps {
  readonly provenance: ProvenanceWriter;
  /** Optional: when unwired (most unit tests), skips notification. */
  readonly notifier?: ProjectMemberAddedNotifier;
  readonly log?: (message: string, detail: Record<string, unknown>) => void;
}

export interface AddNonWorkshopMemberInput extends NonWorkshopMemberActor {
  readonly aidtAdmin?: boolean;
  readonly userId: string;
  readonly role: NonWorkshopMemberRole;
}

export interface AddNonWorkshopMemberOutput {
  readonly aidtAdmin?: boolean;
  readonly projectId: string;
  readonly userId: string;
  readonly role: NonWorkshopMemberRole;
  readonly provenanceEventId: string;
}

export async function addNonWorkshopMember(
  deps: AddNonWorkshopMemberDeps,
  input: AddNonWorkshopMemberInput,
): Promise<AddNonWorkshopMemberOutput> {
  const gate = await authorizeNonWorkshopMember(deps, input, "manage");
  if (gate.container.status === "archived") throw new ProjectError("PROJECT_ARCHIVED");
  // In AIDT the invitation acceptance flow is the only way to join. The write
  // repository repeats these checks after locking the project to cover races.
  const delegation = input.aidtAdmin === undefined ? {} : { aidtAdmin: input.aidtAdmin };
  if (gate.container.aidt) {
    if (!gate.owner || input.aidtAdmin === undefined || input.role !== "collaborator") {
      throw new ProjectError("PROJECT_ROLE_INSUFFICIENT");
    }
    const target = await deps.members.findStanding(input.orgId, input.projectId, gate.container.kind, input.userId);
    if (target.memberRole !== "collaborator") throw new ProjectError("PROJECT_ROLE_INSUFFICIENT");
  } else if (input.aidtAdmin !== undefined) {
    throw new ProjectError("PROJECT_ROLE_INSUFFICIENT");
  }

  let targetInOrg: boolean;
  try {
    targetInOrg = (await deps.identity.findOrgMembership(input.userId, input.orgId)) !== null;
  } catch {
    throw new ProjectError("AUTH_SERVICE_UNAVAILABLE");
  }
  if (!targetInOrg) throw new ProjectError("ORG_ROLE_INSUFFICIENT");

  const outcome = await deps.members.upsertMember({
    actorId: input.actorId,
    ...delegation,
    orgId: input.orgId,
    projectId: input.projectId,
    kind: gate.container.kind,
    userId: input.userId,
    role: input.role,
  });
  switch (outcome.kind) {
    case "not-found":
      throw new ProjectError("NO_PROJECT_ROLE");
    case "forbidden":
    case "last-owner":
      throw new ProjectError("PROJECT_ROLE_INSUFFICIENT");
    case "archived":
      throw new ProjectError("PROJECT_ARCHIVED");
    case "written":
      break;
  }

  const provenanceEventId = await deps.provenance.append({
    orgId: input.orgId,
    type: "role-changed",
    actorId: input.actorId,
    target: { kind: "membership", id: `${input.projectId}:${input.userId}` },
    detail: { op: "non-workshop-member-upserted", containerKind: gate.container.kind, role: outcome.role, ...delegation },
  });

  if (!gate.container.aidt && deps.notifier !== undefined && input.userId !== input.actorId) {
    try {
      await deps.notifier.notifyAdded({
        orgId: input.orgId,
        projectId: input.projectId,
        userId: input.userId,
        actorId: input.actorId,
        role: outcome.role,
      });
    } catch (err) {
      deps.log?.("project member-added notification failed", { projectId: input.projectId, err });
    }
  }

  return { projectId: input.projectId, userId: input.userId, role: outcome.role, ...delegation, provenanceEventId };
}
