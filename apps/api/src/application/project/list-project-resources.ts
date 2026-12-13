/**
 * Project Hub B2-S1 (#4425) `listProjectResources` -- aggregated resource view for a project (six kinds since #4615).
 *
 * Authorization mirrors `get-project-overview.ts`: `authorize(read.published)` against the project
 * object itself; denials pass through `decision.reasonCode` (`ADMIN_NOT_SUPERUSER` / `NO_PROJECT_ROLE`);
 * decision service unavailable ⇒ `AUTH_SERVICE_UNAVAILABLE` (fail closed). Missing container and
 * "no role" are externally indistinguishable.
 *
 * Content exits via `discloseDecided()` -- the repository returns only `Guarded<T>`, making a
 * forgotten authorization check a type error rather than an oversight.
 */
import { project as C } from "@repo/contracts";
import { authorize, type AuthorizeDeps } from "../identity/authorize";
import type { OrgId } from "../../domain/org-id";
import type { LoggerPort } from "../ports/logger.port";
import type { CollectorDeps } from "./collect-evidence/shared";
import type { PermissionDecision } from "../../domain/identity/permission-decision";
import { discloseDecided, isDisclosed } from "../security/permission-filter";
import { ProjectError } from "./errors";
import type { ProjectResourceKind, ProjectResourcePort, ProjectResourceRow } from "./project-resource-ports";

/** Same literal as `OVERVIEW_READ_ACTION`, intentionally matching: asks the same question (can you view this project). */
export const PROJECT_RESOURCE_READ_ACTION = "read.published";

/**
 * Lists all kinds, including 0 -- badges need "how many of this kind", and having none does not
 * mean the key is absent. Values come from the contract (six kinds since #4615); not duplicated here.
 */
export const PROJECT_RESOURCE_KINDS: readonly ProjectResourceKind[] = C.ProjectResourceKind.options;

export interface ProjectResourceDeps {
  readonly auth: AuthorizeDeps;
  readonly resources: ProjectResourcePort;
  /**
   * B3-T1 (#4495): after mounting succeeds, also collects the newly mounted resource into evidence
   * units (`collect-project-evidence.ts`). Optional -- omit to mount without collecting (DB-free
   * tests or wiring without evidence repo). Collection failures never fail the mount; logged only.
   */
  readonly evidence?: CollectorDeps;
  readonly logger?: Pick<LoggerPort, "error">;
}

export interface ProjectResourceViewer {
  readonly userId: string;
  readonly orgId: OrgId;
  readonly projectId: string;
}

export interface ListProjectResourcesOutput {
  readonly items: readonly ProjectResourceRow[];
  readonly counts: Record<ProjectResourceKind, number>;
}

/** Shared project-membership gate for all three use cases; throws `ProjectError`, returns a decision usable for disclosure. */
export async function authorizeProjectResourceAccess(
  deps: ProjectResourceDeps,
  input: ProjectResourceViewer,
): Promise<PermissionDecision> {
  let decision: PermissionDecision;
  try {
    decision = await authorize(deps.auth, {
      userId: input.userId,
      orgId: input.orgId,
      projectId: input.projectId,
      object: { kind: "project", id: input.projectId },
      action: PROJECT_RESOURCE_READ_ACTION,
    });
  } catch {
    throw new ProjectError("AUTH_SERVICE_UNAVAILABLE");
  }
  if (!decision.allowed) {
    throw new ProjectError(
      decision.reasonCode === "ADMIN_NOT_SUPERUSER" ? "ADMIN_NOT_SUPERUSER" : "NO_PROJECT_ROLE",
    );
  }
  return decision;
}

export async function listProjectResources(
  deps: ProjectResourceDeps,
  input: ProjectResourceViewer,
): Promise<ListProjectResourcesOutput> {
  const decision = await authorizeProjectResourceAccess(deps, input);
  const guarded = await deps.resources.listProjectResources(input.orgId, input.projectId);
  const d = discloseDecided(guarded, decision);
  // Already threw on `!allowed` above, so this branch is theoretically unreachable; treat as unauthorized rather than allowing.
  if (!isDisclosed(d)) throw new ProjectError("NO_PROJECT_ROLE");
  // Missing container ⇒ same code as "no role" (see `permission-decision.ts` header).
  if (d.payload === null) throw new ProjectError("NO_PROJECT_ROLE");

  const items = [...d.payload].sort((a, b) =>
    a.linkedAt === b.linkedAt ? a.id.localeCompare(b.id) : a.linkedAt < b.linkedAt ? 1 : -1,
  );
  const counts = Object.fromEntries(PROJECT_RESOURCE_KINDS.map((k) => [k, 0])) as Record<ProjectResourceKind, number>;
  for (const it of items) counts[it.kind] += 1;
  return { items, counts };
}
