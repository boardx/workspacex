/**
 * backlog E2 -- `ensureSampleProject`: every new org gets a built-in, sanitized, ready-to-ask sample project.
 *
 * Same shape as `ensureDefaultAgent` (#662): called once on org creation (`/auth/bootstrap`,
 * `/auth/register-open`), and `scripts/backfill-sample-projects.ts` backfills existing orgs on each deploy.
 *
 * ## No new write paths
 *   · Container goes through `createProject` (sole project creation path in this repo, including
 *     org-role authz and fingerprint idempotency);
 *   · Materials go through `uploadArtifact` (F35 server-side re-validation + object storage +
 *     `STORED` persistence, enqueuing ingestion outbox `EXTRACTED` via `materializeArtifact`) --
 *     indexing runs asynchronously locally in the existing ingestion worker; this use case makes
 *     **no external calls** (works offline).
 *   · Sample tag goes through `project_tags` (`ProjectTagsRepository.updateTags`) without adding
 *     columns to `projects` (I-P33 closed column set).
 *
 * ## Idempotent + resumable
 * Order is "check marker -> create container -> upload materials -> apply tag", with the tag applied **last**:
 *   · Already tagged (including archived) => return immediately without re-seeding, so user-archived
 *     or deleted sample projects are not restored by the backfill script;
 *   · Mid-way failure retry: `createProject` fingerprint replay returns the same container (same actor),
 *     `uploadArtifact` deduplicates by content hash (`duplicate: true`, no new version), then the tag is applied.
 * Known boundary: if a user manually removes the built-in sample tag without archiving, the next
 * backfill will run again (same actor replays the same container without duplicating; a different
 * actor creates a new one).
 */
import type { OrgId } from "../../../domain/org-id";
import { createProject, type CreateProjectDeps } from "../create-project";
import type { ProjectTagsRepository } from "../ports";
import { uploadArtifact, type UploadArtifactDeps } from "../../files/upload-artifact";
import {
  SAMPLE_DOCUMENTS,
  SAMPLE_PROJECT_KIND,
  SAMPLE_PROJECT_NAME,
  SAMPLE_PROJECT_TAG,
  type SampleDocument,
} from "./sample-project-content";

export interface SampleProjectLookup {
  /** Project ID in this org carrying `tag` (including archived); `null` if none. */
  findProjectIdByTag(orgId: OrgId, tag: string): Promise<string | null>;
}

/**
 * #4245 -- Persistent marker for sample projects (`sample_projects`). Unlike the built-in sample tag,
 * it has no user-reachable write/delete path; the E1 funnel uses it to distinguish "citing sample
 * materials" from "citing own materials". Idempotent (duplicate marking does not error).
 */
export interface SampleProjectMarker {
  markSampleProject(orgId: OrgId, projectId: string): Promise<void>;
}

export interface EnsureSampleProjectDeps {
  readonly project: CreateProjectDeps;
  readonly upload: UploadArtifactDeps;
  readonly tags: ProjectTagsRepository;
  readonly lookup: SampleProjectLookup;
  readonly marker: SampleProjectMarker;
  /** For test injection; defaults to `SAMPLE_DOCUMENTS`. */
  readonly documents?: readonly SampleDocument[];
}

export interface EnsureSampleProjectResult {
  readonly projectId: string;
  readonly created: boolean;
}

export class SampleProjectSeedError extends Error {}

/** Wired seeder function (produced by `infrastructure/project/sample-project-seeder.ts`). */
export type SampleProjectSeeder = (input: { orgId: OrgId; actorId: string }) => Promise<EnsureSampleProjectResult>;
export const SAMPLE_PROJECT_SEEDER = Symbol("SampleProjectSeeder");

export async function ensureSampleProject(
  deps: EnsureSampleProjectDeps,
  input: { readonly orgId: OrgId; readonly actorId: string },
): Promise<EnsureSampleProjectResult> {
  const existing = await deps.lookup.findProjectIdByTag(input.orgId, SAMPLE_PROJECT_TAG);
  if (existing !== null) {
    // Backfill marker for legacy orgs seeded before the marker table existed; no-op if already marked.
    await deps.marker.markSampleProject(input.orgId, existing);
    return { projectId: existing, created: false };
  }

  const project = await createProject(deps.project, {
    orgId: input.orgId,
    actorId: input.actorId,
    name: SAMPLE_PROJECT_NAME,
    kind: SAMPLE_PROJECT_KIND,
    blueprintVersionId: null,
  });

  // Mark before upload: if interrupted mid-way, the container is already recognized as a sample with no unmarked window on retry.
  await deps.marker.markSampleProject(input.orgId, project.id);

  const encoder = new TextEncoder();
  const uploaded = await uploadArtifact(deps.upload, {
    orgId: input.orgId,
    projectId: project.id,
    agendaSegmentId: null,
    confidential: false,
    actorId: input.actorId,
    files: (deps.documents ?? SAMPLE_DOCUMENTS).map((d) => ({ filename: d.filename, bytes: encoder.encode(d.body) })),
  });
  const rejected = uploaded.files.filter((f) => f.status === "rejected");
  if (rejected.length > 0) {
    // Do not apply tag yet: the next invocation (or backfill script) will resume from here.
    throw new SampleProjectSeedError(
      `sample project upload rejected: ${rejected.map((f) => `${f.filename}:${f.status === "rejected" ? f.reason.kind : ""}`).join(",")}`,
    );
  }

  const tagged = await deps.tags.updateTags(input.orgId, project.id, [SAMPLE_PROJECT_TAG]);
  if (tagged.kind !== "updated") throw new SampleProjectSeedError("sample project vanished before tagging");

  return { projectId: project.id, created: project.created };
}
