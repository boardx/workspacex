/**
 * Project Hub B2-S1 (#4425) `unlinkProjectResource` -- Unlink one's own resource from a project.
 *
 * Uses the exact same gates as `linkProjectResource` (project member + resource owned by caller),
 * with the persistence action reversed. The resource remains intact and simply returns to "not linked
 * to any project" -- the link table is the only table modified.
 * `removed: false` = gates passed, but the resource was not linked to this project (not an error; the other half of idempotence).
 */
import type { OrgId } from "../../domain/org-id";
import { ProjectError } from "./errors";
import { authorizeProjectResourceAccess, type ProjectResourceDeps } from "./list-project-resources";
import type { ProjectLinkableResourceKind } from "./project-resource-ports";

export interface UnlinkProjectResourceInput {
  readonly userId: string;
  readonly orgId: OrgId;
  readonly projectId: string;
  readonly kind: ProjectLinkableResourceKind;
  readonly resourceId: string;
}

export async function unlinkProjectResource(
  deps: ProjectResourceDeps,
  input: UnlinkProjectResourceInput,
): Promise<{ readonly removed: boolean }> {
  await authorizeProjectResourceAccess(deps, input);

  const owned = await deps.resources.isOwnedResource(input.orgId, input.kind, input.resourceId, input.userId);
  if (!owned) throw new ProjectError("RESOURCE_NOT_FOUND");

  const removed = await deps.resources.unlinkResource(input.orgId, input.projectId, input.kind, input.resourceId);
  return { removed };
}
