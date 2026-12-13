/**
 * `recommendCanvasTemplates` -- server side for the **canvas template recommendations** row in chat
 * suggestions (issue #2825; contract in `packages/contracts/src/chat.ts` under the same operation --
 * design delta pending sign-off, materials in
 * `phases/phase-01-run-a-project/design-deltas/canvas-template-recommendations/`).
 *
 * ## This file only fetches data and authorizes; all selection logic is pure
 *
 * All rules for "which templates to recommend" live in `domain/canvas/template-recommendation.ts`
 * (`recommendTemplatesForTurn`) -- a pure I/O-free function so assertions like "recommend journey map
 * after persona" need no database. This file handles three data fetches:
 *
 * 1. **Authorize + read thread body** -- verbatim the same guarded read path as `getThread`
 *    (`resolveVisibility` -> `findMessages` -> `discloseDecided`, see `get-thread.ts` header).
 *    Does not reuse `summarizePersonaFromThread`'s `findMessageLocation` entry: that path needs an
 *    anchor `messageId` (for provenance backlinks), whereas this operation is read-only with no
 *    anchor concept; forcing the frontend to fetch messages first just to supply a `messageId` would
 *    add an unnecessary round trip to a read-only endpoint.
 * 2. **Read published templates** -- via `listTemplates` (`filter: "published"`), the **same** use case
 *    and visibility check used by template-admin, `canvas-template-guidance.ts` system-prompt
 *    injection, and `summarize-persona-from-thread.ts`. Never hand-write `WHERE status='published'`
 *    here (per `list-templates.ts` header: sharing avoids a second filter declaration).
 * 3. **Build the prompt sent on click** -- also pure (`buildRecommendationPrompt`), since it depends
 *    on the fence-format conventions of `buildCanvasTemplateGuidance`, which are backend facts.
 *
 * ## Return an empty list rather than failing when the template store is unavailable
 *
 * Same discipline as `canvas-template-guidance.ts` / `summarize-persona-from-thread.ts`:
 * if the template table hiccups, the user-visible result should be "no recommendation chips this time",
 * not a red error banner in chat -- the suggestion row is an enhancement, not a prerequisite.
 *
 * ⚠ Invisible/nonexistent threads still throw `ThreadNotVisibleError` (same exit as `getThread`):
 *   that is an authz failure, not degradation; swallowing it would leak recommendations for a thread
 *   the caller is not allowed to see.
 */
import type { OrgId } from "../../domain/org-id";
import { chat as C } from "@repo/contracts";
import {
  buildRecommendationPrompt,
  detectCanvasTemplateKeys,
  recommendTemplatesForTurn,
  type RecommendableTemplate,
} from "../../domain/canvas/template-recommendation";
import { listTemplates, type ListTemplatesDeps } from "../canvas/list-templates";
import { discloseDecided, isDisclosed } from "../security/permission-filter";
import type { ChatRepository } from "./ports";
import { ThreadNotVisibleError } from "./get-thread";
import { resolveVisibility, type ResolveVisibilityDeps } from "./resolve-visibility";

export interface RecommendCanvasTemplatesDeps
  extends ResolveVisibilityDeps, ListTemplatesDeps {
  readonly chat: ChatRepository;
}

export interface RecommendCanvasTemplatesInput {
  readonly userId: string;
  readonly orgId: OrgId;
  /** 🔴 #594: `null` = personal thread branch (not a "missing" placeholder), same as `getThread`. */
  readonly projectId: string | null;
  readonly threadId: string;
}

export interface RecommendedCanvasTemplate {
  readonly key: string;
  readonly displayName: string;
  readonly prompt: string;
}

/**
 * Max chips per row. Contract `out.items` is `.max(4)`, while here we use 3 -- CopilotKit's model
 * follow-up suggestions (2-4 items) render alongside in the same row, and overflowing one line pushes
 * the composer down. The contract cap is intentionally wider: it is a hard response-body bound, while
 * this is a product judgment of what looks good right now; the two should not be the same number.
 */
const MAX_RECOMMENDATIONS = 3;

export async function recommendCanvasTemplates(
  deps: RecommendCanvasTemplatesDeps,
  input: RecommendCanvasTemplatesInput,
): Promise<{ readonly items: readonly RecommendedCanvasTemplate[] }> {
  const outcome = await resolveVisibility(deps, input);
  if (outcome.kind !== "allow") throw new ThreadNotVisibleError();

  const guarded = await deps.chat.findMessages(input.orgId, input.threadId);
  if (guarded === null) throw new ThreadNotVisibleError();
  const disclosed = discloseDecided(guarded, outcome.base);
  if (!isDisclosed(disclosed)) throw new ThreadNotVisibleError();

  // Message repo returns messages ordered by timestamp and ID ascending. Current turn = latest user request + following assistant messages.
  const messages = disclosed.payload;
  const latestHumanIndex = messages.map(({ authorKind }) => authorKind).lastIndexOf("human");
  const latestHuman = messages[latestHumanIndex];
  if (!latestHuman) return { items: [] };
  const threadText = messages.map((m) => m.body).join("\n\n");
  const currentReplies = messages.slice(latestHumanIndex + 1).filter((m) => m.authorKind === "agent");
  const drawnThisTurn = [
    ...detectCanvasTemplateKeys(currentReplies.map((m) => m.body).join("\n\n")),
    ...(currentReplies.some((m) => m.authorId === C.PERSONA_SUMMARY_AUTHOR_ID) ? ["persona"] : []),
  ];

  /*
   * "Persona already drawn" has a **second** source; ignoring it would recommend something already done:
   * `summarizePersonaFromThread` outputs a ```mermaid mindmap fence, not a canvas fence --
   * `detectCanvasTemplateKeys` cannot see it (it scans the issue #1493 `template: <key>` syntax, while
   * persona summary uses an earlier landing path). Check `authorId === PERSONA_SUMMARY_AUTHOR_ID` on
   * that output message: the exact same constant and fact already used by `personaAlreadyGenerated` in
   * frontend `copilotkit-v2-panel-body.tsx` (contract `chat.PERSONA_SUMMARY_AUTHOR_ID` is the sole shared source).
   */
  const drawnKeys = [
    ...detectCanvasTemplateKeys(threadText),
    ...(disclosed.payload.some((m) => m.authorId === C.PERSONA_SUMMARY_AUTHOR_ID)
      ? ["persona"]
      : []),
  ];

  let published: readonly RecommendableTemplate[] = [];
  try {
    const listed = await listTemplates(deps, {
      userId: input.userId,
      orgId: input.orgId,
      filter: "published",
    });
    published = listed.templates.map((t) => ({
      key: t.key,
      displayName: t.displayName,
      recommendAfter: t.recommendAfter,
    }));
  } catch {
    // See file header: template store unavailable => no recommendation chips this turn, not an error.
    return { items: [] };
  }

  return {
    items: recommendTemplatesForTurn({ request: latestHuman.body, drawnThisTurn, drawnKeys, published, limit: MAX_RECOMMENDATIONS })
      .map((t) => ({ ...t, prompt: buildRecommendationPrompt(t) })),
  };
}
