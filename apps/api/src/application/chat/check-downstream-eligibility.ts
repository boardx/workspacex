/**
 * `checkDownstreamEligibility` -- UC-21: citation eligibility gate (F114 / uc-8-3 R4 / I-34).
 *
 * ## Why this does not call phase-00 `artifact.referenceForDownstream` directly
 *
 * `usecases.md` states verbatim: "this gate must be phase-00 `artifact`'s `referenceForDownstream`; chat must not
 * judge snapshot status itself". However, `referenceForDownstream`'s eligibility check (`judgeCitation`) reads
 * `BindingRepository.findAnchorsForArtifact`, whose rows are only written by `bindToProjectStep` -- and as
 * `land-as-artifact.ts` header records, this UC does not call `bindToProjectStep` (`landAsArtifact`'s contract
 * input has no `agendaSegmentId`).
 *
 * Thus "the exact same gate" is literally unreachable -- this function instead performs an equivalent check of the
 * **same rule**: `isEligibleForDownstream(mode) <=> mode === "pinned"`, checking the exact same fact as `judgeCitation`
 * ("is this artifact frozen to an immutable snapshot"), just reading this bundle's own `mode` instead of phase-00's
 * binding table. **Registered as a contract gap** (`KNOWN_CONTRACT_GAPS.C_CHAT_10` in `chat.ts`) rather than
 * pretending alignment exists.
 *
 * The 4-value -> 5-value mapping of `purpose` is likewise noted in that gap (`C_CHAT_2` verbatim): we provide an
 * explicit, readable mapping table here as a **temporary** conversion pending formal human ruling, rather than
 * pretending the gap is resolved.
 */
import type { OrgId } from "../../domain/org-id";
import { isEligibleForDownstream } from "../../domain/chat/artifact-landing";
import type { ArtifactLandingRepository } from "./artifact-landing-ports";
import type { ChatRepository } from "./ports";
import { resolveVisibility, type ResolveVisibilityDeps } from "./resolve-visibility";
import { ThreadNotVisibleError } from "./get-thread";

export type ChatDownstreamPurposeName =
  "report-final" | "submit-acceptance" | "decision-evidence" | "write-back-kg";

/**
 * Chat's four `purpose` values -> one of phase-00's five `artifact.DownstreamPurpose` values.
 * ⚠ **Temporary mapping**, see file header -- the gap registered in `C_CHAT_2` remains unresolved; this only gives
 * each of the four values a readable name for audit `detail` logging and does not affect this function's verdict
 * (which depends solely on `mode`, see below).
 */
export const CHAT_TO_ARTIFACT_PURPOSE: Readonly<Record<ChatDownstreamPurposeName, string>> = {
  "report-final": "report-final",
  "submit-acceptance": "acceptance",
  "decision-evidence": "decision-reference",
  "write-back-kg": "graph-writeback",
};

export class ArtifactLandingNotFoundError extends Error {
  constructor() {
    super("artifact_landing_not_found");
  }
}

/** I-34: anything other than `pinned` is rejected with an error pointing to "must be finalized as a pinned snapshot first". */
export class RequiresPinnedError extends Error {
  constructor() {
    super("requires_pinned");
  }
}

export interface CheckDownstreamEligibilityDeps extends ResolveVisibilityDeps {
  readonly chat: ChatRepository;
  readonly landings: ArtifactLandingRepository;
}

export interface CheckDownstreamEligibilityInput {
  readonly userId: string;
  readonly orgId: OrgId;
  readonly artifactId: string;
  readonly purpose: ChatDownstreamPurposeName;
}

export interface CheckDownstreamEligibilityResult {
  readonly allowed: true;
  readonly versionId: string;
}

export async function checkDownstreamEligibility(
  deps: CheckDownstreamEligibilityDeps,
  input: CheckDownstreamEligibilityInput,
): Promise<CheckDownstreamEligibilityResult> {
  const { orgId, artifactId } = input;

  const landing = await deps.landings.findByArtifactId(orgId, artifactId);
  if (landing === null) throw new ArtifactLandingNotFoundError();

  // Invisible and nonexistent share one exit (I-3): the caller must be able to see the thread owning this artifact first.
  // `resolveVisibility` requires `projectId` -- taken from the thread's own record, not from caller input
  // (this function's contract input only has `artifactId`/`purpose`, not `projectId`).
  const threadFacts = await deps.chat.findThreadFacts(orgId, landing.threadId);
  if (threadFacts === null) throw new ThreadNotVisibleError();

  const outcome = await resolveVisibility(deps, {
    userId: input.userId, orgId, projectId: threadFacts.projectId, threadId: landing.threadId,
  });
  if (outcome.kind !== "allow") throw new ThreadNotVisibleError();

  if (!isEligibleForDownstream(landing.mode)) {
    throw new RequiresPinnedError();
  }

  // When `landing.mode === "pinned"`, `versionId` is guaranteed non-null by the CHECK constraint on `chat_artifact_landings`
  // (see migration) -- the non-null assertion here simply informs the type system of what the DB already guarantees.
  return { allowed: true, versionId: landing.versionId! };
}
