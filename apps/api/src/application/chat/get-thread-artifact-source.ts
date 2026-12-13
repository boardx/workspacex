/**
 * `getThreadArtifactSource` -- retrieves the source markdown of a landing so the diagram modal can
 * initialize with the latest saved version on reopen (design-delta chat-persona-roundtrip G1b,
 * confirmed 2026-08-18; contract under the same name in `packages/contracts/src/chat.ts`).
 *
 * ⚠ **Drafts visible only to creator -> NOT_VISIBLE for others** (same shape as I-36): matches
 *   `listThreadArtifacts` hiding semantics -- a draft hidden in the list also cannot have its source
 *   read; "not found" and "not visible" share one exit to prevent probing (I-3).
 * ⚠ **Read-only port, no new versioning mechanism** (D-38 continuation): reads back bytes already
 *   written by phase-00 `materializeArtifact` (`storageKey` uses the same key function as the write,
 *   never a second path builder); this function writes nothing.
 * ⚠ `STORAGE_UNAVAILABLE`: bytes live in object storage, so unreadable bytes (missing key or storage
 *   error) are a real failure -- if the landing row exists but bytes cannot be read, return 503
 *   honestly instead of pretending "no saved version".
 */
import type { OrgId } from "../../domain/org-id";
import { storageKey } from "../../domain/artifact/materialization";
import type { ArtifactRepository, ObjectStore } from "../artifact/ports";
import type { ArtifactLandingRepository } from "./artifact-landing-ports";
import type { ResolveVisibilityDeps } from "./resolve-visibility";
import { canReadChatArtifactSource } from "./artifact-source-access";
import { ThreadNotVisibleError } from "./get-thread";

export class ArtifactSourceStorageUnavailableError extends Error {}

export interface GetThreadArtifactSourceDeps extends ResolveVisibilityDeps {
  readonly landings: ArtifactLandingRepository;
  readonly artifacts: ArtifactRepository;
  readonly store: ObjectStore;
}

export interface GetThreadArtifactSourceInput {
  readonly userId: string;
  readonly orgId: OrgId;
  /** `null` = personal thread (human decision, 2026-08-21) -- see the same-named field comment in `list-thread-artifacts.ts`. */
  readonly projectId: string | null;
  readonly threadId: string;
  readonly artifactId: string;
}

export interface GetThreadArtifactSourceResult {
  readonly markdown: string;
  readonly version: number | null;
  readonly immutableRevision: string;
  readonly savedAt: string;
  readonly savedBy: string;
}

export async function getThreadArtifactSource(
  deps: GetThreadArtifactSourceDeps,
  input: GetThreadArtifactSourceInput,
): Promise<GetThreadArtifactSourceResult> {
  const { userId, orgId, projectId, threadId, artifactId } = input;

  const landing = await deps.landings.findLatestByThreadAndArtifact(orgId, threadId, artifactId);
  if (landing === null || !await canReadChatArtifactSource(deps, {
    userId, orgId, projectId, threadId, mode: landing.mode, createdBy: landing.createdBy,
  })) throw new ThreadNotVisibleError();

  // Each landing creates a new artifact (`land-as-artifact.ts` header), so version is nominally 1;
  // still read head from the version table rather than hardcoding 1 -- hardcoding would be a second declaration of version numbering.
  let markdown: string;
  try {
    const versionNumber = await deps.artifacts.headVersionNumber(orgId, artifactId);
    const bytes = await deps.store.get(
      storageKey({ orgId, artifactId, versionNumber, fileName: "content.md" }),
    );
    if (bytes === null) throw new ArtifactSourceStorageUnavailableError("content.md missing");
    markdown = new TextDecoder().decode(bytes);
  } catch (e) {
    if (e instanceof ArtifactSourceStorageUnavailableError) throw e;
    throw new ArtifactSourceStorageUnavailableError(e instanceof Error ? e.message : String(e));
  }

  return {
    markdown,
    // Same semantics as `listThreadArtifacts`: only pinned has a strictly positive version number; draft => null.
    version: landing.mode === "pinned" ? 1 : null,
    immutableRevision: `artifact-v1:${await deps.artifacts.headVersionNumber(orgId, artifactId)}`,
    savedAt: landing.createdAt,
    savedBy: landing.createdBy,
  };
}
