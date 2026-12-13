/**
 * `updateProjectTags` -- Added 2026-08-16 (F185, delta).
 *
 * Shares the same permission line as `archive-project.ts`: reuses `canManageProjectLifecycle`
 * (relaxed to `lead` or `admin` by 2026-08-06 human decision, #608) instead of inventing a
 * separate `canEditProjectTags` predicate -- tagging is part of project management, not a distinct capability.
 *
 * ⚠ Full-replacement semantics: the `tags` passed by the caller replace the entire set rather than
 *   incremental add/remove (matching `tags` in F180 `updatePersonalTranscriptionMetadata`).
 */
import type { OrgId } from "../../domain/org-id";
import { canManageProjectLifecycle } from "../../domain/project/create-project-rules";
import type { IdentityRepository } from "../identity/ports";
import { ProjectError } from "./errors";
import type { ProjectTagsRepository } from "./ports";

export interface UpdateProjectTagsDeps {
  readonly repo: ProjectTagsRepository;
  readonly identity: IdentityRepository;
}

export interface UpdateProjectTagsInput {
  readonly orgId: OrgId;
  readonly actorId: string;
  readonly projectId: string;
  readonly tags: readonly string[];
}

export interface UpdateProjectTagsOutput {
  readonly id: string;
  readonly tags: readonly string[];
}

export async function updateProjectTags(
  deps: UpdateProjectTagsDeps,
  input: UpdateProjectTagsInput,
): Promise<UpdateProjectTagsOutput> {
  await requireProjectManager(deps.identity, input.actorId, input.orgId);
  const outcome = await deps.repo.updateTags(input.orgId, input.projectId, input.tags);
  switch (outcome.kind) {
    case "updated":
      return { id: outcome.projectId, tags: outcome.tags };
    case "not-found":
      throw new ProjectError("PROJECT_NOT_FOUND");
  }
}


export async function renameProject(
  deps: UpdateProjectTagsDeps,
  input: Omit<UpdateProjectTagsInput, "tags"> & { readonly name: string },
): Promise<{ id: string; name: string }> {
  await requireProjectManager(deps.identity, input.actorId, input.orgId);
  const result = await deps.repo.renameActiveProject(input.orgId, input.projectId, input.name);
  if (!result) throw new ProjectError("PROJECT_NOT_FOUND");
  return result;
}

async function requireProjectManager(identity: IdentityRepository, actorId: string, orgId: OrgId) {
  let orgRole: Awaited<ReturnType<IdentityRepository["findOrgMembership"]>>;
  try {
    orgRole = await identity.findOrgMembership(actorId, orgId);
  } catch {
    // ⚠ Always deny on auth service outage, never fail open (same as `archive-project.ts` / `create-project.ts`).
    throw new ProjectError("AUTH_SERVICE_UNAVAILABLE");
  }

  if (!canManageProjectLifecycle(orgRole?.orgRole ?? null)) {
    throw new ProjectError("ORG_ROLE_INSUFFICIENT");
  }

}
