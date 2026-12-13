/**
 * `listThreadArtifacts` -- UC-22: right-rail "Artifacts" list (F114 · uc-8-3 R5 / I-36 / V7).
 *
 * ⚠ **Drafts are visible only to their creator -> 404 for everyone else** (I-36), using the same
 * "invisible is verbatim identical to nonexistent" exit as all other read paths (I-3): filtering
 * happens here (`application` layer), rather than shipping drafts and hoping the frontend hides them.
 * ⚠ Empty state returns `items: []` with no fabricated outputs (V7) -- there is no branch that
 * inserts a sample row when empty; zero items means length 0.
 */
import type { OrgId } from "../../domain/org-id";
import type { LandingModeName } from "../../domain/chat/artifact-landing";
import type { ArtifactLandingRepository } from "./artifact-landing-ports";
import { resolveVisibility, type ResolveVisibilityDeps } from "./resolve-visibility";
import { ThreadNotVisibleError } from "./get-thread";

export interface ThreadArtifactItem {
  readonly artifactId: string;
  readonly title: string;
  readonly mode: LandingModeName;
  readonly version: number | null;
  readonly pinnedBy: string | null;
  readonly pinnedAt: string | null;
  readonly hasSource: boolean;
  /**
   * Source message of the landing (`chat_artifact_landings.message_id`, direct projection of a NOT NULL column).
   * design-delta chat-persona-roundtrip G1a (confirmed 2026-08-18): the frontend uses this to link
   * "the latest saved version of this message"; signed off as strict `string`, not nullable.
   */
  readonly messageId: string;
}

export interface ListThreadArtifactsDeps extends ResolveVisibilityDeps {
  readonly landings: ArtifactLandingRepository;
}

export interface ListThreadArtifactsInput {
  readonly userId: string;
  readonly orgId: OrgId;
  /**
   * `null` = personal thread (human decision, 2026-08-21) -- `resolveVisibility` dispatches
   * `projectId === null` to `resolvePersonalVisibility` (same dispatch rule as `landAsArtifact`,
   * not newly invented here). The controller normalizes a missing query param to `null`, not
   * `undefined` -- `resolveVisibility` would treat `undefined` as a project thread missing
   * `projectId` and take the wrong branch.
   */
  readonly projectId: string | null;
  readonly threadId: string;
}

export interface ListThreadArtifactsResult {
  readonly items: readonly ThreadArtifactItem[];
}

export async function listThreadArtifacts(
  deps: ListThreadArtifactsDeps,
  input: ListThreadArtifactsInput,
): Promise<ListThreadArtifactsResult> {
  const { userId, orgId, projectId, threadId } = input;

  const outcome = await resolveVisibility(deps, { userId, orgId, projectId, threadId });
  if (outcome.kind !== "allow") throw new ThreadNotVisibleError();

  const rows = await deps.landings.listByThread(orgId, threadId);
  const visible = rows
    // I-36: drafts are visible only to the creator, excluding project/org admins -- there is
    // intentionally no "admin exception" branch (draft creator-only visibility has no role exceptions).
    .filter((r) => r.mode !== "draft" || r.createdBy === userId);

  // One row per artifactId.
  //
  // `landAsArtifact` can now accept `artifactId` to save as the **next version of the same
  // artifact** (so one artifactId can have multiple landing rows). That is a version line of one
  // output, not multiple outputs -- listing N rows would make the right rail look like N distinct artifacts.
  //
  // ⚠ Identity transform for data landed before this field existed: back then every landing created
  //   a new artifact, so each artifactId had exactly one row, dedup drops nothing, and `version` stays 1.
  //   Keeps the **latest** row per artifact (`listByThread` is sorted by created_at ASC; later overwrites earlier).
  const latestByArtifact = new Map<string, (typeof visible)[number]>();
  const versionCount = new Map<string, number>();
  for (const r of visible) {
    latestByArtifact.set(r.artifactId, r);
    versionCount.set(r.artifactId, (versionCount.get(r.artifactId) ?? 0) + 1);
  }

  const items = [...latestByArtifact.values()].map((r) => ({
    artifactId: r.artifactId,
    title: r.title,
    mode: r.mode,
    // Only pinned artifacts have a strictly positive version number = number of landings on this artifact
    // (each landing produces exactly one version; see `land-as-artifact.ts`). Single landing => 1,
    // verbatim identical to behavior before this change.
    version: r.mode === "pinned" ? (versionCount.get(r.artifactId) ?? 1) : null,
    pinnedBy: r.mode === "pinned" ? r.createdBy : null,
    pinnedAt: r.mode === "pinned" ? r.createdAt : null,
    hasSource: r.hasSource,
    messageId: r.messageId,
  }));

  return { items };
}
