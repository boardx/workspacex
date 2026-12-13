/**
 * Project Hub B2-S5 (#4429) -- repository port for the settings page "AI Permissions": which sources may enter the project brain.
 *
 * Separate file and provider (same pattern as `retention-policy-ports.ts` / `PROJECT_TAGS_REPOSITORY`): side table
 * `project_ai_settings` has at most one row per project, and **no row is not an error** -- the use case interprets it as
 * "all allowed by default", while the repository does not fabricate a default row (which would erase the fact of "who
 * configured it and when").
 *
 * ## Why `find` returns `Guarded<...>` while `upsert` returns a bare row
 *
 *   - Read: discloses tenant data to a user, so it goes through `permission-filter` -- the use case unwraps via
 *     `discloseDecided` using the `authorize(read.published)` decision, making forgotten authorization a type error.
 *   - Write: returns the **caller's own submitted set** plus `updated_by = caller` (same "echo of the caller's own
 *     request" argument as `pg-project-tags-repository.ts`), disclosing nothing owned by others; write authorization
 *     runs first in the use case via `authorizeManageMembers`, which throws rather than returning a decision object.
 */
import type { project } from "@repo/contracts";
import type { z } from "zod";
import type { OrgId } from "../../domain/org-id";
import type { Guarded } from "../security/permission-filter";

export type ProjectAiSourceKind = z.infer<typeof project.ProjectAiSourceKind>;

export interface ProjectAiSettingsRow {
  readonly projectId: string;
  readonly allowedSources: readonly ProjectAiSourceKind[];
  /** ISO 8601。 */
  readonly updatedAt: string;
  readonly updatedBy: string;
}

export interface UpsertProjectAiSettingsCommand {
  readonly orgId: OrgId;
  readonly projectId: string;
  readonly allowedSources: readonly ProjectAiSourceKind[];
  readonly updatedBy: string;
}

export type UpsertProjectAiSettingsOutcome =
  | { readonly kind: "upserted"; readonly row: ProjectAiSettingsRow }
  /** Container does not exist (or does not belong to this org) -- use case maps to `NO_PROJECT_ROLE`, indistinguishable from having no role. */
  | { readonly kind: "not-found" };

export interface ProjectAiSettingsRepository {
  /** No row => `null` payload (still exits through guard; default values are decided by the use case). */
  find(orgId: OrgId, projectId: string): Promise<Guarded<ProjectAiSettingsRow | null>>;
  upsert(cmd: UpsertProjectAiSettingsCommand): Promise<UpsertProjectAiSettingsOutcome>;
}

export const PROJECT_AI_SETTINGS_REPOSITORY = Symbol("ProjectAiSettingsRepository");
