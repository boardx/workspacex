/**
 * `locateCitation` -- UC-15: locate a citation.
 *
 * ## `ANCHOR_UNRESOLVABLE` is not "temporarily not found" (I-24)
 *
 * Contract note verbatim: "this citation is disqualified" -- if upstream is finalizing,
 * finalization must be rejected (UC-20's `CITATION_UNRESOLVABLE_REQUIRES_DRAFT`). Thus this
 * check is **structural**:
 *   · `anchor_kind='message'` pointing to a nonexistent message ⇒ that anchor had no original
 *     target from the moment it was written, not "this read failed".
 * The DB CHECK constraint (migration `chat_citations_anchor_field_matches_kind`) already enforces
 * the "kind's corresponding field is non-null" half; this supplies the other half -- "what that
 * field points to actually exists".
 *
 * ## Visibility takes the stricter of the two (I-11)
 *
 * This implementation enforces the visibility of the "message containing the citation" --
 * `sourceFullName` / the anchor itself are not permission objects in this repo (they are columns
 * on the citation row, not threads/projects). If a source has stricter visibility (e.g. a private
 * source material), that is a hook for the next step; this function records that known boundary
 * instead of pretending a nonexistent "material visibility" check is wired (hence no
 * `MissingSourceVisibilityGap` -- currently the only source check is whether the artifact exists;
 * see `artifactExists`).
 */
import type { OrgId } from "../../domain/org-id";
import type { ChatCitationRow, ChatRepository } from "./ports";
import { resolveVisibility, type ResolveVisibilityDeps } from "./resolve-visibility";
import { ThreadNotVisibleError } from "./get-thread";

export interface LocateCitationDeps extends ResolveVisibilityDeps {
  readonly chat: ChatRepository;
}

export interface LocateCitationInput {
  readonly userId: string;
  readonly orgId: OrgId;
  readonly citationId: string;
}

export interface LocateCitationResult {
  readonly index: number;
  readonly sourceFullName: string;
  readonly anchor: {
    readonly kind: "page" | "transcript" | "message";
    readonly page: number | null;
    readonly range: string | null;
    readonly messageId: string | null;
  };
  readonly locatable: true;
}

/** Citation does not exist -- shares the same exit as "not visible", mapping to contract `NOT_VISIBLE`; see caller mapping. */
export class CitationNotFoundError extends Error {
  constructor() {
    super("citation_not_found");
  }
}

/** I-24: This citation is disqualified, not "temporarily not found". */
export class AnchorUnresolvableError extends Error {
  constructor(readonly reason: string) {
    super("anchor_unresolvable");
  }
}

/** Source material has been deleted -- contract `SOURCE_ARTIFACT_DELETED`. */
export class SourceArtifactDeletedError extends Error {
  constructor() {
    super("source_artifact_deleted");
  }
}

export async function locateCitation(
  deps: LocateCitationDeps,
  input: LocateCitationInput,
): Promise<LocateCitationResult> {
  const citation = await deps.chat.findCitation(input.orgId, input.citationId);
  if (citation === null) throw new CitationNotFoundError();

  const location = await deps.chat.findMessageLocation(input.orgId, citation.messageId);
  // The message holding the citation no longer exists -- shouldn't happen under FK cascade delete,
  // but still handle via the shared "not visible / not found" exit rather than surfacing another error.
  if (location === null) throw new ThreadNotVisibleError();

  const outcome = await resolveVisibility(deps, {
    userId: input.userId,
    orgId: input.orgId,
    projectId: location.projectId,
    threadId: location.threadId,
  });
  if (outcome.kind !== "allow") throw new ThreadNotVisibleError();

  // Deleted source material ⇒ SOURCE_ARTIFACT_DELETED, checked before structural resolution --
  // a citation pointing to deleted material cannot resolve to the original even if its anchor fields are "complete".
  if (citation.sourceArtifactId !== null) {
    const exists = await deps.chat.artifactExists(input.orgId, citation.sourceArtifactId);
    if (!exists) throw new SourceArtifactDeletedError();
  }

  await assertAnchorResolvable(deps.chat, input.orgId, citation);

  return {
    index: citation.index,
    sourceFullName: citation.sourceFullName,
    anchor: {
      kind: citation.anchorKind,
      page: citation.anchorPage,
      range: citation.anchorRange,
      messageId: citation.anchorMessageId,
    },
    locatable: true,
  };
}

/**
 * F114 · V4d's "100% locatable" reuses this check rather than duplicating it (single source of truth).
 *
 * Checks the **exact same** two things as `locateCitation` -- whether the source material was
 * deleted and whether the anchor is structurally resolvable -- except without visibility checks
 * (callers already passed their own visibility gate to obtain the citation list) and without
 * throwing: pre-finalization asks "is any citation in this batch disqualified", and upon the
 * first failure the caller rejects the entire finalization request rather than throwing a single
 * citation's exception to the client.
 */
export async function isCitationLocatable(
  chat: ChatRepository,
  orgId: OrgId,
  citation: ChatCitationRow,
): Promise<boolean> {
  if (citation.sourceArtifactId !== null) {
    const exists = await chat.artifactExists(orgId, citation.sourceArtifactId);
    if (!exists) return false;
  }
  try {
    await assertAnchorResolvable(chat, orgId, citation);
    return true;
  } catch (e) {
    if (e instanceof AnchorUnresolvableError) return false;
    throw e;
  }
}

/**
 * Structural locatability check. DB CHECK already ensures "kind's corresponding field is non-null";
 * this supplies the second half -- "what that field points to actually exists". Exhaustively covers
 * all three `anchorKind` values (`.strict()` 3-value enum) with no `default`: adding a fourth anchor
 * kind in the contract will fail compilation here instead of silently passing.
 */
async function assertAnchorResolvable(
  chat: ChatRepository,
  orgId: OrgId,
  citation: ChatCitationRow,
): Promise<void> {
  switch (citation.anchorKind) {
    case "page":
      if (citation.anchorPage === null || citation.anchorPage <= 0) {
        throw new AnchorUnresolvableError("page anchor missing a positive page number");
      }
      return;
    case "transcript":
      if (citation.anchorRange === null || citation.anchorRange.trim() === "") {
        throw new AnchorUnresolvableError("transcript anchor missing a time range");
      }
      return;
    case "message": {
      if (citation.anchorMessageId === null) {
        throw new AnchorUnresolvableError("message anchor missing a target messageId");
      }
      const exists = await chat.messageExists(orgId, citation.anchorMessageId);
      if (!exists) throw new AnchorUnresolvableError("message anchor points at a message that no longer exists");
      return;
    }
  }
}
