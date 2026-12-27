/**
 * Project Hub B3-T5 (#4499) `listNonWorkshopMembers` -- collaborator list for research / user-insight
 * projects, plus the shared gate `authorizeNonWorkshopMember` used by all three use cases.
 *
 * ## Check order (rationale for each step is in the contract operation header)
 *
 *   ① `findContainer`: nonexistent ⇒ `NO_PROJECT_ROLE` (indistinguishable from "no role").
 *   ② `findOrgMembership`: auth service unavailable ⇒ `AUTH_SERVICE_UNAVAILABLE` (never degrade to allow).
 *   ③ `kind === "workshop"`: org member ⇒ `ProjectKindMismatchError` (400, no code);
 *      non-org member ⇒ `NO_PROJECT_ROLE` -- ② before ③ so outsiders cannot probe "this id is a workshop".
 *   ④ `findStanding` + `decideNonWorkshopMemberAccess` (domain): throw by `reason` on denial.
 *
 * The list is unwrapped via `discloseDecided()` -- the repository only yields `Guarded<T>`, making a
 * forgotten auth check a type error rather than an oversight.
 */
import type { OrgId } from "../../domain/org-id";
import type { OrgMembershipRow, DecisionIdFactory, IdentityRepository } from "../identity/ports";
import type { PermissionDecision } from "../../domain/identity/permission-decision";
import {
  decideNonWorkshopMemberAccess,
  type NonWorkshopMemberAction,
} from "../../domain/project/non-workshop-member-access";
import { discloseDecided, isDisclosed } from "../security/permission-filter";
import { ProjectError, ProjectKindMismatchError } from "./errors";
import type {
  NonWorkshopContainer,
  NonWorkshopKind,
  NonWorkshopMemberRepository,
  NonWorkshopMemberRow,
} from "./non-workshop-member-ports";

export interface NonWorkshopMemberDeps {
  readonly identity: IdentityRepository;
  readonly ids: DecisionIdFactory;
  readonly members: NonWorkshopMemberRepository;
}

export interface NonWorkshopMemberActor {
  readonly actorId: string;
  readonly orgId: OrgId;
  readonly projectId: string;
}

export interface NonWorkshopMemberGate {
  readonly owner: boolean;
  readonly container: NonWorkshopContainer & { readonly kind: NonWorkshopKind };
  readonly decision: PermissionDecision;
}

export async function authorizeNonWorkshopMember(
  deps: NonWorkshopMemberDeps,
  input: NonWorkshopMemberActor,
  action: NonWorkshopMemberAction,
): Promise<NonWorkshopMemberGate> {
  const container = await deps.members.findContainer(input.orgId, input.projectId);
  if (container === null) throw new ProjectError("NO_PROJECT_ROLE");

  let orgMembership: OrgMembershipRow | null;
  try {
    orgMembership = await deps.identity.findOrgMembership(input.actorId, input.orgId);
  } catch {
    throw new ProjectError("AUTH_SERVICE_UNAVAILABLE");
  }

  if (container.kind === "workshop") {
    if (orgMembership === null) throw new ProjectError("NO_PROJECT_ROLE");
    throw new ProjectKindMismatchError();
  }
  const kind: NonWorkshopKind = container.kind;

  const standing = await deps.members.findStanding(input.orgId, input.projectId, kind, input.actorId);
  const verdict = decideNonWorkshopMemberAccess({
    decisionId: deps.ids.next(),
    action,
    orgRole: orgMembership?.orgRole ?? null,
    aidt: !!container.aidt,
    aidtAdmin: !!standing.aidtAdmin,
    memberRole: standing.memberRole,
    containerHasOwner: standing.containerHasOwner,
  });
  if (verdict.reason !== null) throw new ProjectError(verdict.reason);

  return { owner: standing.memberRole === "owner", container: { ...container, kind }, decision: verdict.decision };
}

export interface ListNonWorkshopMembersOutput {
  readonly aidt?: boolean;
  readonly members: readonly NonWorkshopMemberRow[];
}

export async function listNonWorkshopMembers(
  deps: NonWorkshopMemberDeps,
  input: NonWorkshopMemberActor,
): Promise<ListNonWorkshopMembersOutput> {
  const gate = await authorizeNonWorkshopMember(deps, input, "read");
  const guarded = await deps.members.listMembers(input.orgId, input.projectId, gate.container.kind);
  const d = discloseDecided(guarded, gate.decision);
  // Already threw by `reason` above, so this branch is theoretically unreachable; deny rather than allow if reached.
  if (!isDisclosed(d)) throw new ProjectError("NO_PROJECT_ROLE");
  return { members: d.payload, ...(gate.container.aidt ? { aidt: true } : {}) };
}
