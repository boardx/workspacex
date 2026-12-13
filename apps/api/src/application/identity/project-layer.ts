/**
 * #4584 -- The **sole** assembly point for `decide()`'s project-layer input: "where does this person stand in this project".
 *
 * ## Why this is needed
 *
 * Previously `authorize()` read `findProjectMembership` (`project_memberships`) directly. That table only
 * holds workshop rows (F128 composite FK); non-workshop containers (only `general` as of #4615) store
 * membership in `general_project_members` (B3-T5 two tiers) -- so `authorize()` always returned
 * `NO_PROJECT_ROLE` for them, blocking even listed leads from opening their own project workbench (#4584).
 *
 * ## Why solve this in the identity layer instead of branching on `kind` in every use case
 *
 * Overview, resource linking, sources, AI permissions, project brain -- over a dozen use cases ask the
 * same question through `authorize()`. Resolving the two-tier standing into the project layer here (with
 * explicit `containerKind`) requires zero changes in those use cases; workshop-only actions are uniformly
 * blocked by `decide()` narrowing on `containerKind` via `NON_WORKSHOP_CONTAINER_ACTIONS`. Mapping rules
 * (two tiers → matrix rows, org lead/admin read-only) live in `nonWorkshopProjectLayer` inside
 * `domain/project/non-workshop-member-access.ts`, alongside T5 roster criteria.
 *
 * ## Query order
 *
 * Read the workshop row first (hot path, single query, identical to before); only when absent, read
 * non-workshop standing. `findNonWorkshopStanding` returns `null` for workshops or missing projects ⇒
 * falls back to "no project role", preserving exact external behavior (`NO_PROJECT_ROLE` and missing
 * project remain indistinguishable).
 *
 * ⚠ Callers that read `findProjectMembership` directly (agenda, board, invites, recording, canvas…)
 *   **bypass** this and stay closed for non-workshop containers -- those are workshop mechanisms and should stay closed.
 */
import type { OrgRole } from "../../domain/identity/roles";
import type { ProjectLayerInput } from "../../domain/identity/permission-decision";
import type { OrgId } from "../../domain/org-id";
import { nonWorkshopProjectLayer } from "../../domain/project/non-workshop-member-access";
import type { IdentityRepository } from "./ports";

export interface ResolveProjectLayerInput {
  readonly userId: string;
  readonly projectId: string;
  readonly orgId: OrgId;
  /** Caller's org role (already read by the caller via `findOrgMembership`, avoiding a duplicate read). */
  readonly orgRole: OrgRole | null;
}

const NO_PROJECT_ROLE: ProjectLayerInput = { role: null, groupId: null, isHost: false };

export async function resolveProjectLayer(
  repo: Pick<IdentityRepository, "findProjectMembership" | "findNonWorkshopStanding">,
  input: ResolveProjectLayerInput,
): Promise<ProjectLayerInput> {
  const workshop = await repo.findProjectMembership(input.userId, input.projectId, input.orgId);
  if (workshop !== null) {
    return {
      role: workshop.projectRole,
      groupId: workshop.groupId,
      isHost: workshop.isHost,
      containerKind: "workshop",
    };
  }
  const standing = await repo.findNonWorkshopStanding(input.userId, input.projectId, input.orgId);
  if (standing === null) return NO_PROJECT_ROLE;
  return nonWorkshopProjectLayer({
    containerKind: standing.containerKind,
    memberRole: standing.memberRole,
    orgRole: input.orgRole,
  });
}
