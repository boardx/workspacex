/**
 * UC-P4 `unarchiveProject` -- archiving is reversible (U-2(1) decision a), F124.
 *
 * ⚠ **Does not copy F22 org-freeze irreversibility**: org freeze is irreversible and its cost is
 * borne by the org (rare operation); project archiving is a routine action where irreversibility
 * is far costlier (U-2(1) decision verbatim). ⇒ This operation exists and **shares the archiver's
 * permission without inventing a new role** -- reuses `canManageProjectLifecycle` for the same
 * reason as `archive-project.ts` header. ⚠ That criterion was relaxed on 2026-08-06 to "`lead` or
 * `admin`" (#608, overriding U-4 decision A), so by reusing it this file **also** allows `admin`
 * to unarchive; see the corresponding paragraph in `archive-project.ts` header for impact.
 *
 * ⚠ **Unconditionally idempotent**: unarchiving an already `active` project returns current state
 * without error -- same precedent as `PgOrgLifecycleRepository.reactivate`; contract
 * `unarchiveProject.err` has no "already active" code, and we do not invent one.
 *
 * ⚠ Absence of `provenanceEventId` follows the P3 precedent in `archive-project.ts` --
 * "unarchived" is likewise not in `ProvenanceEventType`.
 */
import type { OrgId } from "../../domain/org-id";
import { canManageProjectLifecycle } from "../../domain/project/create-project-rules";
import type { IdentityRepository } from "../identity/ports";
import { ProjectError } from "./errors";
import type { ProjectArchiveRepository } from "./ports";

export interface UnarchiveProjectDeps {
  readonly repo: ProjectArchiveRepository;
  readonly identity: IdentityRepository;
}

export interface UnarchiveProjectInput {
  readonly orgId: OrgId;
  readonly actorId: string;
  readonly projectId: string;
}

export interface UnarchiveProjectOutput {
  readonly projectId: string;
  readonly status: "active";
}

export async function unarchiveProject(
  deps: UnarchiveProjectDeps,
  input: UnarchiveProjectInput,
): Promise<UnarchiveProjectOutput> {
  let orgRole: Awaited<ReturnType<IdentityRepository["findOrgMembership"]>>;
  try {
    orgRole = await deps.identity.findOrgMembership(input.actorId, input.orgId);
  } catch {
    throw new ProjectError("AUTH_SERVICE_UNAVAILABLE");
  }

  if (!canManageProjectLifecycle(orgRole?.orgRole ?? null)) {
    throw new ProjectError("ORG_ROLE_INSUFFICIENT");
  }

  const outcome = await deps.repo.unarchive(input.orgId, input.projectId);
  if (outcome.kind === "not-found") {
    throw new ProjectError("ORG_ROLE_INSUFFICIENT");
  }
  return { projectId: outcome.projectId, status: "active" };
}
