/**
 * `summarizePersonaFromThread` -- connects the built-in canvas template `persona` into chat:
 * scans persona information actually written in the thread and lands it as an Artifact (reusing
 * F114's landing mechanism; see "mechanism delegation" in `land-as-artifact.ts` header). Contract
 * surface is `summarizePersonaFromThread` in `packages/contracts/src/chat.ts`
 * (`KNOWN_CONTRACT_GAPS.C_CHAT_11`, signed off via design-delta chat-persona-roundtrip,
 * confirmed 2026-08-18: always draft, placeholder on insufficient info, output also enters the
 * thread as an assistant message (mindmap fence) and returns `resultMessageId`).
 *
 * ## This function does only one thing itself: hand thread bodies to `landAsArtifact`
 *
 * "What counts as persona info" and "what to do when missing" are delegated to the pure function
 * `buildPersonaLanding` in `domain/canvas/persona-summary.ts`; "how to land as an Artifact,
 * authorize, and compute provenance" are delegated to the existing `landAsArtifact`. This file
 * decides two things itself: (1) **which messages to read** from the thread (same auth path as
 * `landAsArtifact` and `getThread` -- `findMessageLocation`, then `resolveVisibility`, then the
 * guarded `findMessages` read path; see `get-thread.ts` header); and (2) (added in this fix)
 * **querying what the org's currently published `persona` template looks like** -- field/section
 * names are no longer hardcoded defaults from `persona-summary.ts`, but DB rows read by
 * `resolvePersonaTemplateFields`, using the same table and `listTemplates` use case as
 * template-admin display and `canvas-template-guidance.ts` (issue #1493) chat system prompt
 * injection -- ChatUI "Generate Persona" previously drifted completely from admin template
 * management (bug: chat hardcoded 9 field names while admin could customize arbitrary fields/keys)
 * because this code never queried the DB; now unified to a single source of truth.
 *
 * ⚠ The `resolveVisibility` call here and the one `landAsArtifact` performs internally are
 *   **not reusing the same decision** -- they are two independent checks, each for its own
 *   operation (here for reading message bodies; inside `landAsArtifact` for checking write
 *   permission). Both check the same `(userId, orgId, threadId)` so results will not diverge;
 *   merging them would require adding a "decision already computed, trust me" escape hatch to
 *   `landAsArtifact`, which is exactly the shape `Guarded` in `permission-filter.ts` exists to
 *   prevent (decision and use must stay close enough that an unchecked value cannot sneak in).
 */
import { chat as C } from "@repo/contracts";
import type { OrgId } from "../../domain/org-id";
import {
  buildPersonaLanding,
  buildPersonaMindmapBody,
  DEFAULT_PERSONA_TEMPLATE,
  type PersonaTemplateFields,
} from "../../domain/canvas/persona-summary";
import { discloseDecided, isDisclosed } from "../security/permission-filter";
import { listTemplates, type ListTemplatesDeps } from "../canvas/list-templates";
import type { ChatRepository } from "./ports";
import { resolveVisibility, type ResolveVisibilityDeps } from "./resolve-visibility";
import { ThreadNotVisibleError } from "./get-thread";
import {
  landAsArtifact,
  type LandAsArtifactDeps,
  type LandAsArtifactResult,
} from "./land-as-artifact";

export interface SummarizePersonaFromThreadDeps
  extends ResolveVisibilityDeps, LandAsArtifactDeps, ListTemplatesDeps {
  readonly chat: ChatRepository;
}

/**
 * Resolve which `persona` field/section names to use -- queries the org's **published**
 * `persona` template row (same table and `listTemplates` use case as template-admin display
 * and `canvas-template-guidance.ts`, without opening a second query -- the "share to avoid a
 * second filter declaration" rule in `list-templates.ts` header applies here too).
 *
 * Degrades gracefully on failure without blocking persona summarization: if reading fails or
 * the org has never published a persona template (including built-in default), fall back to
 * `DEFAULT_PERSONA_TEMPLATE` -- following `canvas-template-guidance.ts` discipline so a
 * template-table hiccup does not break the "Generate Persona" button.
 */
async function resolvePersonaTemplateFields(
  deps: ListTemplatesDeps,
  input: { readonly userId: string; readonly orgId: OrgId },
): Promise<PersonaTemplateFields> {
  try {
    const { templates } = await listTemplates(deps, {
      userId: input.userId,
      orgId: input.orgId,
      filter: "published",
    });
    const persona = templates.find((t) => t.key === "persona");
    if (!persona) return DEFAULT_PERSONA_TEMPLATE;

    const ordered = [...persona.sections].sort((a, b) => a.order - b.order);
    // Header vs body split matches `canvas-template-guidance.ts` exactly: short-text type
    // is a header field, and all others are body sections -- do not rewrite the same rule in a third place.
    const fields = ordered.filter((s) => s.type === "短文本").map((s) => s.name);
    const sections = ordered.filter((s) => s.type !== "短文本").map((s) => s.name);
    if (fields.length === 0 && sections.length === 0) return DEFAULT_PERSONA_TEMPLATE;
    return { fields, sections };
  } catch {
    return DEFAULT_PERSONA_TEMPLATE;
  }
}

export interface SummarizePersonaFromThreadInput {
  readonly userId: string;
  readonly orgId: OrgId;
  readonly threadId: string;
  /** Anchor message triggering this summary -- same as `landAsArtifact`'s `messageId`, used for provenance backlink. */
  readonly messageId: string;
}

/**
 * `author_id` of the G2 assistant message (design-delta chat-persona-roundtrip, confirmed
 * 2026-08-18). This is not a reply from a published Agent (`agent_id` is always NULL), but
 * the output of the persona-summary port itself -- a stable port identifier shared by tests
 * and frontend detection.
 *
 * 2026-09-04 (issue #2694 fix) -- Constant definition moved to `@repo/contracts`
 * (`chat.PERSONA_SUMMARY_AUTHOR_ID`), only re-exported here: the frontend needs the same value
 * to check "whether the thread already has a persisted persona artifact", and `apps/web` cannot
 * import `apps/api`; string literals must have a single authoritative source, and the contracts
 * package is the only intersection readable by both sides.
 */
export const PERSONA_SUMMARY_AUTHOR_ID = C.PERSONA_SUMMARY_AUTHOR_ID;

export type SummarizePersonaFromThreadResult = LandAsArtifactResult & {
  /** false ⇒ no recognizable persona info found in thread body; landed content uses "insufficient info" placeholders. */
  readonly sufficient: boolean;
  /** Assistant message id where the persona mindmap was persisted (contract `out.resultMessageId`). */
  readonly resultMessageId: string;
};

export async function summarizePersonaFromThread(
  deps: SummarizePersonaFromThreadDeps,
  input: SummarizePersonaFromThreadInput,
): Promise<SummarizePersonaFromThreadResult> {
  const location = await deps.chat.findMessageLocation(input.orgId, input.messageId);
  if (location === null || location.threadId !== input.threadId) {
    throw new ThreadNotVisibleError();
  }

  const outcome = await resolveVisibility(deps, {
    userId: input.userId,
    orgId: input.orgId,
    projectId: location.projectId,
    threadId: input.threadId,
  });
  if (outcome.kind !== "allow") throw new ThreadNotVisibleError();

  const guarded = await deps.chat.findMessages(input.orgId, input.threadId);
  if (guarded === null) throw new ThreadNotVisibleError();
  const disclosed = discloseDecided(guarded, outcome.base);
  if (!isDisclosed(disclosed)) throw new ThreadNotVisibleError();

  // Concatenate all bodies in chronological order -- `buildPersonaLanding` only recognizes literal
  // `field: value` / `## section` / `- bullet`; order only affects "later value overwrites earlier value for the same field"
  // (consistent with what the persona template text syntax already allows).
  const ordered = [...disclosed.payload].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const rawText = ordered.map((m) => m.body).join("\n\n");

  const templateFields = await resolvePersonaTemplateFields(deps, {
    userId: input.userId,
    orgId: input.orgId,
  });
  const draft = buildPersonaLanding(rawText, templateFields);

  const landing = await landAsArtifact(deps, {
    userId: input.userId,
    orgId: input.orgId,
    threadId: input.threadId,
    messageId: input.messageId,
    mode: "draft",
    title: draft.title,
    payloadRef: draft.payloadRef,
  });

  // G2 behavior agreement (signed off confirmed 2026-08-18): output also enters the thread as an assistant message,
  // with a mermaid mindmap fence body (root = persona name, six branches = PERSONA_SECTIONS;
  // when `sufficient: false`, each branch gets an "insufficient info" placeholder). Existing artifact landing
  // behavior is preserved (verbatim from contract use-case table: "also land a draft Artifact (existing behavior preserved)").
  const resultMessageId = deps.artifactIds.next("pmsg");
  await deps.chat.insertAssistantMessage(input.orgId, {
    id: resultMessageId,
    threadId: input.threadId,
    authorId: PERSONA_SUMMARY_AUTHOR_ID,
    body: buildPersonaMindmapBody({
      rawText,
      title: draft.title,
      sufficient: draft.sufficient,
      sections: templateFields.sections,
    }),
    replyToMessageId: input.messageId,
  });

  return { ...landing, sufficient: draft.sufficient, resultMessageId };
}
