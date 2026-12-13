/**
 * issue #4344 — `wx_remember`: the agent's **only** memory tool. It does not write memory directly;
 * it only opens the F17 "Remember" confirmation card beneath the current turn's reply (the same
 * card and `kg_open_memory_card` path used when a user says "Remember: ..."). Memory is written to
 * the knowledge graph only after the user clicks "Remember" (one entry in the thread + one in the
 * personal space, visible and revocable in the panel); clicking "No thanks" writes nothing.
 *
 * The model supplies only the statement to remember. **Thread, message, and requester are always
 * derived from the server-side run** (`agent_runs.thread_id`, `input_message_id`, and the author
 * of the triggering message). Tool arguments neither contain nor accept any IDs — `.strict()`
 * ensures any extra `threadId` / `sourceMessageId` returns 400 instead of being silently ignored.
 *
 * Retired: `wx_memory_search / write / delete` (LangMem + standalone `workspacex_memory` DB) are
 * no longer exposed to agents; code and data remain (see `standard-memory.ts`), but they are
 * removed from the native allowlist.
 */
import { z } from "zod";
import { NativeSessionResolveInput } from "./native-session-binding";

export const STANDARD_REMEMBER_TOOL = "wx_remember" as const;
/** Matches the maximum length of `KgMemoryCard.items[].statement` and `kg_open_memory_card`. */
export const REMEMBER_STATEMENT_MAX = 2000;

export const RememberInput = z.object({
  statement: z.string().min(2).max(REMEMBER_STATEMENT_MAX).regex(/\S/),
}).strict();

/**
 * Specific reasons a confirmation card cannot be opened (never collapsed into a generic "unavailable"):
 * - `not_personal_thread`: long-term memory is only recorded in the user's personal thread (same
 *   boundary as F17 / F11); project threads do not open a card;
 * - `not_thread_owner`: the current turn was not initiated by the thread owner (F17 E1);
 * - `statement_rejected`: the database rejected the statement (blank or too long).
 */
export const RememberRefusalCode = z.enum(["not_personal_thread", "not_thread_owner", "statement_rejected"]);
export type RememberRefusalCode = z.infer<typeof RememberRefusalCode>;

export const RememberOutput = z.discriminatedUnion("outcome", [
  /** Opened a new confirmation card: nothing is saved yet, awaiting user confirmation. */
  z.object({ outcome: z.literal("card_opened"), cardId: z.string().min(1), statement: z.string(), saved: z.literal(false), instruction: z.string() }).strict(),
  /** A card is already open for this turn (either the user explicitly requested it or the tool was already called): at most one card per turn. */
  z.object({ outcome: z.literal("card_already_open"), cardId: z.string().min(1), saved: z.literal(false), instruction: z.string() }).strict(),
  z.object({ outcome: z.literal("refused"), code: RememberRefusalCode, saved: z.literal(false), instruction: z.string() }).strict(),
]);
export type RememberOutput = z.infer<typeof RememberOutput>;

const identity = NativeSessionResolveInput.omit({ runId: true }).extend({
  toolCallId: z.string().min(1).max(256),
  permissionRequestId: z.string().uuid().optional(),
});
export const StandardRememberInvocation = identity.extend({
  toolName: z.literal(STANDARD_REMEMBER_TOOL),
  toolArgs: RememberInput,
}).strict();
export type StandardRememberInvocation = z.infer<typeof StandardRememberInvocation>;

/**
 * Error codes returned by the Python side to the model when the gateway rejects the call (1:1
 * mapping from HTTP status, never collapsed into a generic "unavailable"):
 * 400 -> `remember_invalid_request` (contract violation, e.g., extra IDs);
 * 401 / 403 -> `remember_not_authorized` (run ended, lease lost, or thread not visible to caller);
 * other (503, timeout, invalid response) -> `remember_unavailable`.
 * In all three cases no card was opened and nothing was saved. Opening a card is idempotent per
 * run (`UNIQUE (org_id, run_id)` on `kg_memory_cards`), so retries never create a second card.
 */
export const RememberFailureCode = z.enum(["remember_invalid_request", "remember_not_authorized", "remember_unavailable"]);

export const STANDARD_REMEMBER_LIMITS = { deadlineMs: 10000, maxResponseBytes: 65536 } as const;
