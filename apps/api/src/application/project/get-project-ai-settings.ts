/**
 * B2-S5 `getProjectAiSettings` (#4429) -- read a project's "AI permissions": which sources are allowed into the project brain.
 *
 * Read gate follows the same line as `get-project-overview.ts`: `authorize(read.published)` on the project itself --
 * all four project roles (including observer) carry this action; non-members ⇒ `NO_PROJECT_ROLE`, org admin/compliance
 * crossing the project layer ⇒ `ADMIN_NOT_SUPERUSER` (already separated by `decide()`, forwarded here); auth service
 * unavailable ⇒ `AUTH_SERVICE_UNAVAILABLE`, never degrade to allow.
 *
 * ## No row = all allowed by default
 *
 * The side table has at most one row per project; a project never configured returns the full `allowedSources` set
 * with `updatedAt` / `updatedBy` as null -- "never configured" and "explicitly configured to allow all" are two
 * distinct facts, which the frontend distinguishes via `updatedAt`; this use case does not conflate them.
 */
import { project as C } from "@repo/contracts";
import type { OrgId } from "../../domain/org-id";
import { authorize, type AuthorizeDeps } from "../identity/authorize";
import { discloseDecided, isDisclosed } from "../security/permission-filter";
import { ProjectError } from "./errors";
import type { ProjectAiSettingsRepository, ProjectAiSettingsRow, ProjectAiSourceKind } from "./project-ai-settings-ports";

/** Same action literal as `OVERVIEW_READ_ACTION` in `get-project-overview.ts`: asks the same question. */
export const AI_SETTINGS_READ_ACTION = "read.published";

/** Contract enum declaration order = frontend render order = persistence order (single source of truth, not sorted in three places). */
export const ALL_PROJECT_AI_SOURCES: readonly ProjectAiSourceKind[] = C.ProjectAiSourceKind.options;

export interface ProjectAiSettingsOutput {
  readonly projectId: string;
  readonly allowedSources: readonly ProjectAiSourceKind[];
  readonly updatedAt: string | null;
  readonly updatedBy: string | null;
}

export interface GetProjectAiSettingsDeps {
  readonly repo: ProjectAiSettingsRepository;
  readonly auth: AuthorizeDeps;
}

export interface GetProjectAiSettingsInput {
  readonly userId: string;
  readonly orgId: OrgId;
  readonly projectId: string;
}

/** Row -> contract output; `null` row ⇒ all allowed by default. */
export function toProjectAiSettingsOutput(projectId: string, row: ProjectAiSettingsRow | null): ProjectAiSettingsOutput {
  if (row === null) {
    return { projectId, allowedSources: ALL_PROJECT_AI_SOURCES, updatedAt: null, updatedBy: null };
  }
  return { projectId: row.projectId, allowedSources: row.allowedSources, updatedAt: row.updatedAt, updatedBy: row.updatedBy };
}

export async function getProjectAiSettings(
  deps: GetProjectAiSettingsDeps,
  input: GetProjectAiSettingsInput,
): Promise<ProjectAiSettingsOutput> {
  let decision;
  try {
    decision = await authorize(deps.auth, {
      userId: input.userId,
      orgId: input.orgId,
      projectId: input.projectId,
      object: { kind: "project", id: input.projectId },
      action: AI_SETTINGS_READ_ACTION,
    });
  } catch {
    // Always deny when the auth service is unavailable; never degrade to allow (same as `member-authorization.ts`).
    throw new ProjectError("AUTH_SERVICE_UNAVAILABLE");
  }
  if (!decision.allowed) {
    // Layered forwarding (same as `get-project-overview.ts`): fold any other reasonCode into NO_PROJECT_ROLE
    // so codes outside the `getProjectAiSettings` contract cannot escape as 500.
    throw new ProjectError(decision.reasonCode === "ADMIN_NOT_SUPERUSER" ? "ADMIN_NOT_SUPERUSER" : "NO_PROJECT_ROLE");
  }

  const guarded = await deps.repo.find(input.orgId, input.projectId);
  const disclosed = discloseDecided(guarded, decision);
  // `allowed` was checked above, so this branch is theoretically unreachable; kept so an "undecided payload" cannot be extracted at the type level.
  if (!isDisclosed(disclosed)) throw new ProjectError("NO_PROJECT_ROLE");
  return toProjectAiSettingsOutput(input.projectId, disclosed.payload);
}
