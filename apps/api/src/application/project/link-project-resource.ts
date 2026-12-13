/**
 * Project Hub B2-S1 (#4425) `linkProjectResource` -- Link one's own survey / deep research / personal transcription
 * (#4615+: also interview / whiteboard / design) to a project.
 *
 * Two gates in fixed order: (1) project membership (same as `listProjectResources`, including observers);
 * (2) resource exists **and** is owned by the caller -- both "not found" and "not yours" return
 * `RESOURCE_NOT_FOUND` so others' resources cannot be probed. Check project first so non-members cannot
 * even probe whether an id is a valid resource.
 *
 * Idempotent: already linked to this project ⇒ `alreadyLinked: true`, not an error.
 *
 * B3-T1 (#4495): After linking succeeds (including `alreadyLinked` -- re-linking may be intended to pull in
 * new responses), also collect that resource kind into evidence units, plus interviews (which have no link action
 * of their own). Collection reuses gate (1)'s decision; failures are logged without affecting the link result.
 */
import type { OrgId } from "../../domain/org-id";
import { collectProjectEvidence, LINKABLE_KIND_TO_EVIDENCE } from "./collect-project-evidence";
import { ProjectError } from "./errors";
import { authorizeProjectResourceAccess, type ProjectResourceDeps } from "./list-project-resources";
import type { ProjectLinkableResourceKind } from "./project-resource-ports";

export interface LinkProjectResourceInput {
  readonly userId: string;
  readonly orgId: OrgId;
  readonly projectId: string;
  readonly kind: ProjectLinkableResourceKind;
  readonly resourceId: string;
}

export interface LinkProjectResourceOutput {
  readonly projectId: string;
  readonly kind: ProjectLinkableResourceKind;
  readonly resourceId: string;
  readonly alreadyLinked: boolean;
}

export async function linkProjectResource(
  deps: ProjectResourceDeps,
  input: LinkProjectResourceInput,
): Promise<LinkProjectResourceOutput> {
  const decision = await authorizeProjectResourceAccess(deps, input);

  const owned = await deps.resources.isOwnedResource(input.orgId, input.kind, input.resourceId, input.userId);
  if (!owned) throw new ProjectError("RESOURCE_NOT_FOUND");

  const outcome = await deps.resources.linkResource({
    orgId: input.orgId,
    projectId: input.projectId,
    kind: input.kind,
    resourceId: input.resourceId,
    linkedBy: input.userId,
  });
  // Missing container: indistinguishable from "no role" (same as `snapshot === null` in `get-project-overview.ts`).
  if (outcome.kind === "project-not-found") throw new ProjectError("NO_PROJECT_ROLE");

  if (deps.evidence !== undefined) {
    // #4615: Design v1 links without collecting evidence (`LINKABLE_KIND_TO_EVIDENCE.design = null`); interviews still collect as usual.
    const own = LINKABLE_KIND_TO_EVIDENCE[input.kind];
    try {
      await collectProjectEvidence(deps.evidence, {
        orgId: input.orgId,
        projectId: input.projectId,
        decision,
        kinds: own === null ? ["interview_segment"] : [own, "interview_segment"],
      });
    } catch (err) {
      deps.logger?.error("project evidence collect failed after link", {
        traceId: "project-evidence", orgId: input.orgId, projectId: input.projectId, kind: input.kind, resourceId: input.resourceId, err,
      });
    }
  }

  return {
    projectId: input.projectId,
    kind: input.kind,
    resourceId: input.resourceId,
    alreadyLinked: outcome.kind === "already-linked",
  };
}
