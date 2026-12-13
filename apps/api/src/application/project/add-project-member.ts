/**
 * UC-P9 `addProjectMember` -- **both entry points share a single application use case** (Q-4① decision B).
 *
 * Direct org-member assignment (`subject.kind: "orgUser"`) and external/no-signup invite-link join
 * (`subject.kind: "inviteToken"`) diverge in only **one place** here: turning `subject` into a
 * `userId` + grant values (role / isHost / groupId). After that fork, all remaining checks and
 * persistence -- grantor authz (`authorizeManageMembers`), writing `project_memberships`, and
 * writing audit -- are **the exact same code**, not two parallel implementations.
 *
 * ⚠ Same rationale as "why `readContent` does not open a separate endpoint for the personal layer"
 *   (contract header verbatim): a separate endpoint means writing these invariants twice, with
 *   nothing alerting when one copy drifts.
 *   `tests/project/member-two-entries-one-usecase.test.ts` mechanically enforces this: both
 *   `subject.kind` paths must go through the same `authorizeManageMembers` + `members.addMember()`
 *   call before persisting, rather than maintaining separate authz checks or INSERTs.
 *
 * ## `inviteToken` path: role comes from server-recorded grant, never the request body
 *
 * When `subject.kind === "inviteToken"`, `input.projectRole` / `input.isHost` are **ignored**;
 * the persisted role comes from `ResolvedInviteGrant` returned by `resolver.resolveInviteToken()` --
 * locked when the link was issued (same discipline as the "**server-recorded value**" note on
 * `InviteLinkGrant.projectRole`). Trusting the request body would let a holder of a "member"
 * invite token declare themselves `facilitator` on redemption -- the exact privilege escalation
 * "two entry points, one use case" is meant to prevent.
 *
 * `isHost` is always `false` on the `inviteToken` path: `invite_links` (migration 0025) has no
 * `is_host` column, and the existing guest-join write path (guest branch in
 * `pg-invite-link-repository.ts`) also hardcodes `is_host` to `false` -- this function preserves
 * that behavior without inventing a value the link cannot express.
 *
 * ## Handling `projectId` mismatch
 *
 * Invite links carry their own `projectId` (locked at issuance; see `invite_links.project_id`).
 * If it differs from the request path's `projectId`, treat the token as invalid for this project
 * using the same code as "token not found / unredeemed" -- both mean "this entry path cannot
 * proceed", with no need (or contract code) to distinguish them.
 */
import type { OrgId } from "../../domain/org-id";
import type { ProjectRole } from "../../domain/identity/roles";
import type { IdentityRepository } from "../identity/ports";
import type { ProvenanceWriter } from "../provenance/ports";
import { authorizeManageMembers } from "./member-authorization";
import { ProjectError, ProjectMemberAlreadyExistsError } from "./errors";
import type { MemberSubjectResolver, ProjectMembershipRepository } from "./member-ports";

export interface AddProjectMemberDeps {
  readonly identity: IdentityRepository;
  readonly members: ProjectMembershipRepository;
  readonly resolver: MemberSubjectResolver;
  readonly provenance: ProvenanceWriter;
}

export interface AddProjectMemberSubject {
  readonly kind: "orgUser" | "inviteToken";
  /** `userId` when `orgUser`; invite token when `inviteToken` (contract `addProjectMember.in.subject.ref`). */
  readonly ref: string;
}

export interface AddProjectMemberInput {
  readonly actorId: string;
  readonly orgId: OrgId;
  readonly projectId: string;
  readonly subject: AddProjectMemberSubject;
  readonly projectRole: ProjectRole;
  readonly isHost: boolean;
}

export interface AddProjectMemberOutput {
  readonly projectId: string;
  readonly userId: string;
  readonly projectRole: ProjectRole;
  readonly isHost: boolean;
  readonly provenanceEventId: string;
}

export async function addProjectMember(
  deps: AddProjectMemberDeps,
  input: AddProjectMemberInput,
): Promise<AddProjectMemberOutput> {
  await authorizeManageMembers(deps.identity, {
    actorId: input.actorId,
    orgId: input.orgId,
    projectId: input.projectId,
  });

  let userId: string;
  let projectRole: ProjectRole;
  let isHost: boolean;
  let groupId: string | null;

  if (input.subject.kind === "orgUser") {
    userId = input.subject.ref;
    projectRole = input.projectRole;
    isHost = input.isHost;
    groupId = null;
  } else {
    const grant = await deps.resolver.resolveInviteToken(input.orgId, input.subject.ref);
    // Unredeemed / nonexistent / project mismatch -- collapsed into one result for the caller (see file header).
    // ⚠ Contract has no dedicated code for "invalid token"; `NO_PROJECT_ROLE` is the closest existing semantic
    //   ("this request has no usable project-layer identity source") and extends the existing "normal state"
    //   classification rather than inventing a new code.
    if (grant === null || grant.projectId !== input.projectId) {
      throw new ProjectError("NO_PROJECT_ROLE");
    }
    userId = grant.userId;
    projectRole = grant.projectRole;
    isHost = false;
    groupId = grant.groupId;
  }

  const outcome = await deps.members.addMember({
    orgId: input.orgId,
    projectId: input.projectId,
    userId,
    projectRole,
    isHost,
    groupId,
  });

  switch (outcome.kind) {
    case "not-found":
      // Same precedent as `archiveProject`: nonexistent container and "you cannot manage this container" share one code.
      throw new ProjectError("ORG_ROLE_INSUFFICIENT");
    case "archived":
      throw new ProjectError("PROJECT_ARCHIVED");
    case "already-member":
      throw new ProjectMemberAlreadyExistsError();
    case "added":
      break;
  }

  const provenanceEventId = await deps.provenance.append({
    orgId: input.orgId,
    type: "role-changed",
    actorId: input.actorId,
    // ⚠ `membership` is a `ProvenanceTargetKind` member reserved for this domain and previously unused
    //   (`packages/contracts/src/provenance.ts`). There is no single-column membership ID; `(user_id,
    //   project_id)` is the primary key, so compose a readable composite ID instead of fabricating a fake scalar.
    target: { kind: "membership", id: `${input.projectId}:${userId}` },
    detail: { op: "member-added", subjectKind: input.subject.kind, projectRole, isHost },
  });

  return {
    projectId: input.projectId,
    userId,
    projectRole,
    isHost,
    provenanceEventId,
  };
}
