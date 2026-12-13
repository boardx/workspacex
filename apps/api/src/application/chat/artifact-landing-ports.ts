/**
 * F114 -- storage port for landing records. Defined here and implemented by `infrastructure`.
 *
 * Relationship with `application/artifact/ports.ts`: that file owns bytes and version lineage
 * (`ArtifactRepository`/`ObjectStore`), whereas this port only owns "which mode was chosen for
 * this landing, and whether a source was attached" -- a `chat_artifact_landings` row carries no
 * content body, only pointers (`artifactId`/`versionId`) and decision outcomes (`mode`/`hasSource`).
 * See migration header for why `bindToProjectStep` is not reused.
 */
import type { OrgId } from "../../domain/org-id";
import type { LandingModeName } from "../../domain/chat/artifact-landing";

export interface NewArtifactLanding {
  readonly id: string;
  readonly orgId: OrgId;
  readonly threadId: string;
  readonly messageId: string;
  readonly artifactId: string;
  readonly versionId: string | null;
  readonly title: string;
  readonly mode: LandingModeName;
  readonly hasSource: boolean;
  readonly citationCount: number;
  /**
   * F155 L3 -- **bounded excerpt** of the landed content (= first N chars of `content.md` written
   * to object storage; see `LANDED_CONTENT_EXCERPT_MAX_CHARS` in `application/agent-run/file-retrieval.ts`).
   *
   * ⚠ This is **not** storing a second copy of the body in landing records: canonical bytes and
   *   version lineage remain entirely in phase-00 artifacts (the discipline in this file's header
   *   still holds). The sole purpose of storing this excerpt is to give the generated column
   *   `chat_artifact_landings.search_tsv` text to index -- delta §4: "searchable immediately upon
   *   landing, no extra user action". Pulling `content.md` from object storage on every full-text
   *   search would defeat having an index.
   */
  readonly contentExcerpt: string;
  readonly createdBy: string;
}

export interface ArtifactLandingRow {
  readonly id: string;
  readonly threadId: string;
  readonly messageId: string;
  readonly artifactId: string;
  readonly versionId: string | null;
  readonly title: string;
  readonly mode: LandingModeName;
  readonly hasSource: boolean;
  readonly createdBy: string;
  readonly createdAt: string;
}

export interface ArtifactLandingRepository {
  create(row: NewArtifactLanding): Promise<void>;

  /** Entry point for `checkDownstreamEligibility`: an artifactId is landed at most once (this port does not support re-landing the same artifactId; see F114 application layer). */
  findByArtifactId(orgId: OrgId, artifactId: string): Promise<ArtifactLandingRow | null>;

  /** `listThreadArtifacts` (uc-8-3 UC-22): all candidate rows for the right-sidebar "Artifacts" list, before I-36 draft filtering. */
  listByThread(orgId: OrgId, threadId: string): Promise<readonly ArtifactLandingRow[]>;

  /**
   * `getThreadArtifactSource` (design-delta chat-persona-roundtrip G1b): the landing row for a
   * given landing. Signoff note: a `(threadId, artifactId)` pair should theoretically have only
   * one row (each landing creates a new artifact), but the contract defensively specifies "if
   * multiple rows exist, take the latest by `created_at`" -- ordering lives in SQL, not the caller.
   * Before I-36 draft filtering (which belongs to the application layer).
   */
  findLatestByThreadAndArtifact(
    orgId: OrgId,
    threadId: string,
    artifactId: string,
  ): Promise<ArtifactLandingRow | null>;
}

export const ARTIFACT_LANDING_REPOSITORY = Symbol("ArtifactLandingRepository");
