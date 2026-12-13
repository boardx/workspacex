/**
 * B2-S5 `updateProjectAiSettings` (#4429) -- Replace a project's entire set of "AI permission" sources.
 *
 * Write gate reuses `authorizeManageMembers` (project facilitator, or org lead / admin) -- the
 * contract lists the exact same four error codes as `addProjectMember`, which is direct evidence of
 * this rule; do not invent a new "can edit AI settings" predicate (same rationale as
 * `update-project-tags.ts` reusing `canManageProjectLifecycle`).
 * #4584: same gate, project-layer action changed to `settings.manage` (same facilitator row) --
 * research/insight project owners share the facilitator row, passing this gate while still being
 * blocked from workshop roster `member.manage` (container allowlist).
 *
 * ⚠ Full-replacement semantics: `allowedSources` is the complete new set, not a delta; an empty
 *   array is valid (disable all). Deduplicated and normalized into contract enum order so storage
 *   and response share the same canonical shape.
 */
import type { OrgId } from "../../domain/org-id";
import type { IdentityRepository } from "../identity/ports";
import { ProjectError } from "./errors";
import { ALL_PROJECT_AI_SOURCES, toProjectAiSettingsOutput, type ProjectAiSettingsOutput } from "./get-project-ai-settings";
import { authorizeManageMembers, MANAGE_SETTINGS_ACTION } from "./member-authorization";
import type { ProjectAiSettingsRepository, ProjectAiSourceKind } from "./project-ai-settings-ports";

export interface UpdateProjectAiSettingsDeps {
  readonly repo: ProjectAiSettingsRepository;
  readonly identity: IdentityRepository;
}

export interface UpdateProjectAiSettingsInput {
  readonly actorId: string;
  readonly orgId: OrgId;
  readonly projectId: string;
  readonly allowedSources: readonly ProjectAiSourceKind[];
}

/** Deduplicate and sort in contract enum order -- storage, response, and frontend render all share one order. */
export function normalizeAiSources(sources: readonly ProjectAiSourceKind[]): ProjectAiSourceKind[] {
  const wanted = new Set(sources);
  return ALL_PROJECT_AI_SOURCES.filter((k) => wanted.has(k));
}

export async function updateProjectAiSettings(
  deps: UpdateProjectAiSettingsDeps,
  input: UpdateProjectAiSettingsInput,
): Promise<ProjectAiSettingsOutput> {
  await authorizeManageMembers(deps.identity, {
    actorId: input.actorId,
    orgId: input.orgId,
    projectId: input.projectId,
  }, MANAGE_SETTINGS_ACTION);

  const outcome = await deps.repo.upsert({
    orgId: input.orgId,
    projectId: input.projectId,
    allowedSources: normalizeAiSources(input.allowedSources),
    updatedBy: input.actorId,
  });
  switch (outcome.kind) {
    case "upserted":
      return toProjectAiSettingsOutput(input.projectId, outcome.row);
    case "not-found":
      // Org lead / admin takes path #2 without checking project roles, so a missing container is only discovered here;
      // "no such project" and "no role" must remain indistinguishable (see `permission-decision.ts` header).
      throw new ProjectError("NO_PROJECT_ROLE");
  }
}
