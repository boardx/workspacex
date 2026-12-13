/**
 * `landAsArtifact` -- UC-20: land a conclusion / output card as an Artifact (F114 · uc-8-3 R3).
 *
 * ## Scope of delegation (D-38)
 *
 * Byte persistence and version lineage (write-once object storage + one `artifact_versions` row + SHA-256)
 * are **entirely** delegated to phase-00 `artifact`'s `materializeArtifact` (F04) -- this file writes
 * zero bytes and computes zero hashes. `source` is always `"ai-generated"` (`content.md` = `payloadRef`
 * written verbatim, `provenance.json` = three provenance backlinks, fully aligned with the existing
 * two-file plan in `MATERIALIZATION_PLAN["ai-generated"]` without adding a third file).
 *
 * Validity checks for the three modes (draft/live/pinned) -- I-33 ("non-draft must have citations")
 * and V4d ("pinned must be 100% locatable") -- live in a single place in `domain/chat/artifact-landing.ts`;
 * this file only persists the outcome as a row in `chat_artifact_landings`.
 *
 * ⚠ **Registered contract gap** (`KNOWN_CONTRACT_GAPS.C_CHAT_10` in `packages/contracts/src/chat.ts`):
 * does not go through phase-00 `bindToProjectStep` -- that function requires a real `agendaSegmentId`
 * (submitting an output to a project agenda segment), which is not in `landAsArtifact`'s contract input,
 * and saving a draft should not be blocked by `bindToProjectStep`'s internal `group.submitOutput` project
 * role gate (which would prevent "group member", one of this UC's actors, from even saving a draft for
 * themselves). Thus this file only calls `materializeArtifact` to obtain a real version, while mode and
 * source classification live in this bundle's own table.
 */
import { chat as C } from "@repo/contracts";
import type { z } from "zod";
import type { OrgId } from "../../domain/org-id";
import {
  decideLanding,
  type LandingModeName,
} from "../../domain/chat/artifact-landing";
import type { ArtifactRepository, IdFactory, ObjectStore } from "../artifact/ports";
import { materializeArtifact } from "../artifact/materialize-artifact";
import type { ProvenanceWriter } from "../provenance/ports";
import type { ArtifactLandingRepository } from "./artifact-landing-ports";
import { LANDED_CONTENT_EXCERPT_MAX_CHARS } from "../agent-run/file-retrieval";
import type { ChatCitationRow, ChatRepository } from "./ports";
import { isCitationLocatable } from "./locate-citation";
import { resolveVisibility, type ResolveVisibilityDeps } from "./resolve-visibility";
import { ThreadNotVisibleError } from "./get-thread";

export type CitationOut = z.infer<typeof C.Citation>;

export class NoWriteRoleError extends Error {
  constructor() {
    super("no_write_role");
  }
}

/** I-33: empty citation list in non-draft mode -- caller must explicitly resubmit as draft. */
export class MissingProvenanceBacklinkError extends Error {
  constructor() {
    super("missing_provenance_backlink");
  }
}

/** V4d: unlocatable citation in pinned mode -- caller must explicitly resubmit as draft. */
export class CitationUnresolvableRequiresDraftError extends Error {
  constructor() {
    super("citation_unresolvable_requires_draft");
  }
}

/**
 * Personal threads are hard-locked to draft (human decision, 2026-08-21) -- `live`/`pinned` enable
 * project-only downstream flow semantics (`isEligibleForDownstream`), which do not exist on personal
 * threads. Reported separately from `NoWriteRoleError` (that means "no write permission", whereas this
 * means "has write permission, but this mode does not apply to this thread"; conflating them into one
 * error code would prevent clients from knowing whether to suggest retrying with another mode).
 */
export class PersonalThreadRequiresDraftError extends Error {
  constructor() {
    super("personal_thread_requires_draft");
  }
}

export class MaterializationFailedError extends Error {}

export interface LandAsArtifactDeps extends ResolveVisibilityDeps {
  readonly chat: ChatRepository;
  readonly artifacts: ArtifactRepository;
  readonly store: ObjectStore;
  /**
   * ⚠ Named `artifactIds`, not `ids` -- `ResolveVisibilityDeps` (via `AuthorizeDeps`)
   * already declares `ids: DecisionIdFactory` (`next(): string`, no arguments), which has a
   * different signature from `IdFactory` (`next(prefix: string): string`) needed here.
   * Redeclaring with the same name would make the interfaces incompatible -- `artifactIds` in
   * `mutate-thread.ts` is the existing precedent for the same reason, mirrored here.
   */
  readonly artifactIds: IdFactory;
  readonly landings: ArtifactLandingRepository;
  readonly provenance: ProvenanceWriter;
}

export interface LandAsArtifactInput {
  readonly userId: string;
  readonly orgId: OrgId;
  readonly threadId: string;
  readonly messageId: string;
  readonly mode: LandingModeName;
  readonly title: string;
  readonly payloadRef: string;
  /**
   * Append as the next version of **this existing Artifact** (contract `landAsArtifact.in.artifactId`).
   *
   * `undefined` = existing behavior, unchanged: `materializeArtifact` calls `ids.next("art")`
   * to create a new artifact at version 1. When provided, takes the already-supported
   * "adding a version to an EXISTING artifact" branch in `materializeArtifact` (version = head + 1,
   * computed server-side).
   *
   * ⚠ **Not** any arbitrary artifact: it must already have been landed in **this thread** (enforced by
   * the `findLatestByThreadAndArtifact` gate below). Otherwise this field would become an opening to
   * append a version to any artifact in the organization -- the landing path only authorizes the thread,
   * not artifacts from other bundles.
   */
  readonly artifactId?: string;
}

export interface LandAsArtifactResult {
  readonly artifactId: string;
  readonly versionId: string | null;
  readonly contentHash: string | null;
  readonly mode: LandingModeName;
  readonly hasSource: boolean;
  readonly provenanceBacklink: {
    readonly conversationId: string;
    readonly messageId: string;
    readonly citations: readonly CitationOut[];
  };
}

function toCitationOut(row: ChatCitationRow): CitationOut {
  return {
    citationId: row.citationId,
    index: row.index,
    sourceFullName: row.sourceFullName,
    anchor: {
      kind: row.anchorKind,
      page: row.anchorPage,
      range: row.anchorRange,
      messageId: row.anchorMessageId,
    },
  };
}

export async function landAsArtifact(
  deps: LandAsArtifactDeps,
  input: LandAsArtifactInput,
): Promise<LandAsArtifactResult> {
  const { userId, orgId, threadId, messageId, mode, title, payloadRef } = input;
  const targetArtifactId = input.artifactId;

  // Locate the message -- also the entry point for authorization (same discipline as `expandToolCallChain` / `locateCitation`).
  const location = await deps.chat.findMessageLocation(orgId, messageId);
  if (location === null || location.threadId !== threadId) {
    throw new ThreadNotVisibleError();
  }

  const outcome = await resolveVisibility(deps, {
    userId, orgId, projectId: location.projectId, threadId,
  });
  if (outcome.kind !== "allow") throw new ThreadNotVisibleError();

  // Personal thread (human decision, 2026-08-21, resolving the open question from issue #728 round 16 P10):
  // `outcome.actor.projectRole` is always null (personal threads have no project-role dimension; see
  // `resolvePersonalVisibility` in `resolve-visibility.ts`), but reaching this line means
  // `resolveVisibility` has already verified `actorUserId === thread.createdBy`
  // (`projectLayerAllowed` in `decidePersonalThreadRead`) -- i.e., in the personal thread branch,
  // `role === null` does not mean "no permission", it means "this dimension does not apply and authz already passed".
  // The project thread branch cannot reuse this exemption: there, `role === null` genuinely means "no project role".
  const isPersonalThread = outcome.thread.projectId === null;
  if (!isPersonalThread) {
    // Observers never have write access -- same rule as `mutateThread` / `updateAgentRoster`.
    const role = outcome.actor.projectRole;
    if (role === null || role === "observer") {
      throw new NoWriteRoleError();
    }
  } else if (mode !== "draft") {
    // Personal thread landing is hard-locked to draft (same precedent as `summarizePersonaFromThread`,
    // `C_CHAT_11` in `packages/contracts/src/chat.ts`) -- `live`/`pinned` enable downstream flows
    // like report-final/submit-acceptance via `isEligibleForDownstream`,
    // which are project-only semantics inapplicable to personal thread outputs. All current frontend entry points
    // already only send draft (canvas save / land button / persona generation), and this adds a hard backend check
    // rather than relying on the implicit assumption that the frontend happens not to send other modes.
    throw new PersonalThreadRequiresDraftError();
  }

  // Ownership gate for version appending: may only append to an artifact already landed in this thread.
  // Same exit as "not visible / not found" (I-3) -- does not distinguish "id does not exist" from "id exists
  // but does not belong to this thread", otherwise this field becomes an artifact existence oracle.
  if (targetArtifactId !== undefined) {
    const prior = await deps.landings.findLatestByThreadAndArtifact(orgId, threadId, targetArtifactId);
    if (prior === null) throw new ThreadNotVisibleError();
    // Same rule as I-36: another user's draft does not exist to the caller, so the caller cannot append versions to it.
    if (prior.mode === "draft" && prior.createdBy !== userId) throw new ThreadNotVisibleError();
  }

  const citations = await deps.chat.findCitationsForMessage(orgId, messageId);
  const locatableFlags = await Promise.all(
    citations.map((c) => isCitationLocatable(deps.chat, orgId, c)),
  );
  const allCitationsLocatable = locatableFlags.every((v) => v);

  const verdict = decideLanding({
    requestedMode: mode,
    citationCount: citations.length,
    allCitationsLocatable,
  });
  if (verdict.kind === "missing-provenance-backlink") throw new MissingProvenanceBacklinkError();
  if (verdict.kind === "citation-unresolvable-requires-draft") {
    throw new CitationUnresolvableRequiresDraftError();
  }

  const provenanceJson = JSON.stringify({
    conversationId: threadId,
    messageId,
    citations: citations.map(toCitationOut),
  });

  let materialized;
  try {
    materialized = await materializeArtifact(
      { store: deps.store, repo: deps.artifacts, ids: deps.artifactIds },
      {
        orgId,
        // When omitted (`undefined`), `materializeArtifact` takes the `ids.next("art")` creation branch --
        // verbatim identical to behavior before this field existed.
        artifactId: targetArtifactId,
        // When appending a version, `materializeArtifact` does not write a new `artifacts` row; these two fields only
        // matter on the creation branch, but are still passed through to stay consistent with existing calls.
        projectId: location.projectId,
        source: "ai-generated",
        title,
        actorId: userId,
        ...(targetArtifactId === undefined
          ? {}
          : // Reuses F44's existing "someone added a version to an existing artifact" semantics verbatim without adding a new enum.
            { versionCreatorKind: "user" as const, versionChangeSource: "materialize" as const }),
        parts: {
          "content.md": new TextEncoder().encode(payloadRef),
          "provenance.json": new TextEncoder().encode(provenanceJson),
        },
      },
    );
  } catch (e) {
    throw new MaterializationFailedError(e instanceof Error ? e.message : String(e));
  }

  const landingId = deps.artifactIds.next("land");
  await deps.landings.create({
    id: landingId,
    orgId,
    threadId,
    messageId,
    artifactId: materialized.artifactId,
    versionId: verdict.mode === "pinned" ? materialized.versionId : null,
    title,
    mode: verdict.mode,
    hasSource: verdict.hasSource,
    citationCount: citations.length,
    // F155 L3 (delta §4): searchable upon landing. `payloadRef` is the exact body just written to `content.md`
    // (including mermaid source edited on the canvas); take a bounded prefix to feed the `search_tsv` generated column.
    // **Unlanded** diagrams (where the user did not click save) are therefore naturally excluded from the index --
    // which is the exact boundary required by verification V3, with no extra branching needed.
    contentExcerpt: payloadRef.slice(0, LANDED_CONTENT_EXCERPT_MAX_CHARS),
    createdBy: userId,
  });

  await deps.provenance.append({
    orgId,
    type: "generated",
    actorId: userId,
    target: { kind: "artifact", id: materialized.artifactId },
    detail: { threadId, messageId, mode: verdict.mode, hasSource: verdict.hasSource },
  });

  return {
    artifactId: materialized.artifactId,
    versionId: verdict.mode === "pinned" ? materialized.versionId : null,
    contentHash: verdict.mode === "pinned" ? materialized.contentHash : null,
    mode: verdict.mode,
    hasSource: verdict.hasSource,
    provenanceBacklink: {
      conversationId: threadId,
      messageId,
      citations: citations.map(toCitationOut),
    },
  };
}
