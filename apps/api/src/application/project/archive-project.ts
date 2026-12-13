/**
 * UC-P4 `archiveProject` -- one of two states (Q-5 decision B), F124.
 *
 * Archiving and restoring follow the org lead / admin management permissions.
 *
 * ## U-2⑵: Reject archiving when an `active` agenda segment exists; failure code is intentionally unnamed
 *
 * See `ProjectArchiveBlockedByActiveSegmentError` in `./errors.ts` and `KNOWN_CONTRACT_GAPS.P7` in
 * `packages/contracts/src/project.ts`. This function translates the repository's `active-segment-exists`
 * result verbatim into that codeless error without inventing a contract code.
 *
 * ## `provenanceEventId` is absent, following the P3 precedent in `createProject`
 *
 * Contract `archiveProject.out` requires `provenanceEventId: z.string()`, but `ProvenanceEventType`
 * has no "project archived" type (`KNOWN_CONTRACT_GAPS.P3` explicitly names "project archived" as
 * one of the four missing event types). The reasoning why all three alternatives are blocked is
 * identical to `create-project.ts`'s header: adding an enum member amends a signed-off shared bundle,
 * borrowing an existing type writes wrong semantics into the append-only audit stream, and fabricating
 * a fake id is "all green but vacuous".
 * ⇒ This function likewise **omits one field**, pinned by `tests/project/archive-four-consequences.test.ts`.
 */
import type { OrgId } from "../../domain/org-id";
import { canManageProjectLifecycle } from "../../domain/project/create-project-rules";
import type { IdentityRepository } from "../identity/ports";
import { ProjectArchiveBlockedByActiveSegmentError, ProjectError } from "./errors";
import type { ProjectArchiveRepository } from "./ports";

export interface ArchiveProjectDeps {
  readonly repo: ProjectArchiveRepository;
  readonly identity: IdentityRepository;
}

export interface ArchiveProjectInput {
  readonly orgId: OrgId;
  readonly actorId: string;
  readonly projectId: string;
}

/** ⚠ Response body omits `provenanceEventId` -- see P3 precedent in file header. */
export interface ArchiveProjectOutput {
  readonly projectId: string;
  readonly status: "archived";
}

export async function archiveProject(
  deps: ArchiveProjectDeps,
  input: ArchiveProjectInput,
): Promise<ArchiveProjectOutput> {
  let orgRole: Awaited<ReturnType<IdentityRepository["findOrgMembership"]>>;
  try {
    orgRole = await deps.identity.findOrgMembership(input.actorId, input.orgId);
  } catch {
    // ⚠ Always deny when the auth service is unavailable; **never degrade to allow** (same as `create-project.ts`).
    throw new ProjectError("AUTH_SERVICE_UNAVAILABLE");
  }

  if (!canManageProjectLifecycle(orgRole?.orgRole ?? null)) {
    throw new ProjectError("ORG_ROLE_INSUFFICIENT");
  }

  const outcome = await deps.repo.archive(input.orgId, input.projectId);
  switch (outcome.kind) {
    case "archived":
      return { projectId: outcome.projectId, status: "archived" };
    case "already-archived":
      throw new ProjectError("PROJECT_ARCHIVED");
    case "active-segment-exists":
      throw new ProjectArchiveBlockedByActiveSegmentError();
    case "not-found":
      // Contract has no NOT_FOUND: following `createProject`'s precedent of "same code for non-member and non-lead",
      // a nonexistent container and "you cannot manage this container" map to the same code to avoid leaking existence.
      throw new ProjectError("ORG_ROLE_INSUFFICIENT");
  }
}
