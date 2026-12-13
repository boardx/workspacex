import { SkillActivityFact } from "./skill-activity";
import { z } from "zod";
import { InterjectionStatus } from "./interjection-status";
import { StandardCapabilityDescriptor } from "./standard-capabilities";

/**
 * `skillDisplayName` (#3063) — display-name snapshot of the skill invoked by a `call_skill` step,
 * resolved on the run side from pinned skills (`PinnedSkillContent.name` via `readPinnedSkills`)
 * using `args.skill_stable_name`. Because #3058 normalized `stable_name` to a compliant slug
 * (non-ASCII names -> `skill-<8-char hex>`), readability is carried here.
 *
 * WARNING: This is not a second id-to-name lookup table: `skills.name` remains the single source
 * of truth, and this field is a point-in-time projection (like `args` / `packageDigest`) so
 * consumers need not re-query. When unresolvable (unmounted skill, unexpected args, or non-`call_skill`),
 * the key is omitted and the display layer falls back to echoing `skill_stable_name` verbatim.
 */
/** Durable public execution activity; never contains private model reasoning. */
export const AGUI_EXECUTION_EVENT_NAME = "execution_event" as const;
const base = { source: z.literal("legacy").optional(), attemptId: z.string().optional(), runId: z.string().min(1), seq: z.number().int().nonnegative(), emittedAt: z.string() };
/**
 * Shared field bodies for the two halves of a journaled tool call (`tool_start` / `tool_end`),
 * hoisted into named constants rather than inlined in the union so `subtask-run.ts` (issue #3100
 * D6) can reuse the exact same field names and validation rules without duplicating them. The
 * union member shapes remain identical.
 */
/** Observed tool adapter source. A remote build revision is optional until verified;
 * capability package descriptors used for admission remain strictly pinned.
 */
const sourceDescriptor = StandardCapabilityDescriptor.innerType().shape.source;
export const ToolImplementationSource = sourceDescriptor.extend({ revision: sourceDescriptor.shape.revision.optional() });
const standardToolTraceFields = {
  capabilityId: z.string().regex(/^WX-T[0-9]{3}$/).optional(),
  implementationSource: ToolImplementationSource.optional(),
};
export const ToolCallStartFields = {
  ...standardToolTraceFields,
  toolCallId: z.string().min(1), sourceToolCallId: z.string().min(1).optional(), toolName: z.string(),
  capability: StandardCapabilityDescriptor.optional(), args: z.unknown(),
  planningNote: z.string().max(4000).optional(), skillDisplayName: z.string().min(1).max(200).optional(),
} as const;
export const ToolCallEndFields = {
  ...standardToolTraceFields,
  /** Elapsed time between the observed start and completion callbacks. */
  durationMs: z.number().int().nonnegative().finite().optional(),
  toolCallId: z.string().min(1), sourceToolCallId: z.string().min(1).optional(), toolName: z.string(),
  capability: StandardCapabilityDescriptor.optional(), result: z.unknown(), ok: z.boolean(),
} as const;
/**
 * issue #3322 — intermediate progress emitted **while** a tool call is executing.
 *
 * ## Why a new event kind instead of reusing existing ones
 *
 * Previously, a tool call had only two timestamps in the journal: `tool_start` and `tool_end`.
 * Long-running `call_skill` calls (e.g., 4-minute PPTX generation in issue #3316) appeared as a
 * blank void because intermediate progress facts were never emitted.
 *
 * WARNING: **Do not put progress stages into `SkillActivityFact`**: that is a strict **provenance**
 * audit contract (which skill, digest, and body were read). Mixing mutable, droppable display
 * updates into it would degrade an auditable provenance record into a log.
 *
 * ## `message` is a **system-authored** summary line, not forwarded model output
 *
 * Same privacy discipline as `text_delta`/`skill_activity`: never include private model reasoning
 * or in-progress sub-model output. Include only public-safe caller facts (current step, chars
 * generated). The 200-char cap is hard — it is a single human-readable status line, not a data bus.
 *
 * ## Droppable and **not** part of terminal state
 *
 * Progress events are throttled samples (see `_ProgressThrottle` in Python `call_skill`); dropping
 * some never affects terminal state. Consumers must **never** infer tool success from progress
 * events — only `tool_end.ok` is authoritative.
 */
export const ToolProgressFields = {
  toolCallId: z.string().min(1), sourceToolCallId: z.string().min(1).optional(),
  toolName: z.string(), message: z.string().min(1).max(200),
} as const;
/**
 * Wire format for progress events between `deep-agent-service` and `apps/api` (LangGraph `custom`
 * stream). Shares the exact same channel and envelope shape as `SkillActivityStream`, differing
 * only in `type`, so `deep-agent-model-provider.ts` only needs one extra SSE branch.
 */
export const ToolProgressStream = z.object({
  type: z.literal("tool_progress"), version: z.literal(1),
  toolCallId: z.string().min(1).max(256), toolName: z.string().min(1).max(200),
  message: z.string().min(1).max(200),
}).strict();
export type ToolProgressStream = z.infer<typeof ToolProgressStream>;
export const ExecutionEvent = z.discriminatedUnion("kind", [
  z.object({ ...base, kind: z.literal("skill_activity"), fact: SkillActivityFact }),
  /**
   * 2026-09-22 (local-edition failure discipline; see `skillActivityDeliveryDiscipline` in
   * `deployment.ts`) — skill provenance facts were **not received** for this turn, and this
   * edition's discipline does not fail the entire run as a result.
   *
   * WARNING: This is a **missing-page marker**, not a provenance fact: it stays outside
   * `SkillActivityFact` (which is a strict public provenance shape) so troubleshooting can cleanly
   * distinguish "no skill was used" from "a skill was used but its activity was not recorded".
   */
  z.object({ ...base, kind: z.literal("skill_activity_gap"), note: z.string().min(1).max(400) }),
  z.object({ ...base, kind: z.literal("interjection"), interjectionId: z.string(), text: z.string(), status: InterjectionStatus }),
  z.object({ ...base, kind: z.literal("status"), status: z.enum(["running", "succeeded", "failed", "paused", "cancelled", "awaiting_tool_permission"]) }),
  z.object({ ...base, kind: z.literal("final_message"), messageId: z.string().min(1) }),
  z.object({ ...base, kind: z.literal("text_delta"), messageId: z.string().min(1), delta: z.string() }),
  z.object({ ...base, kind: z.literal("tool_start"), ...ToolCallStartFields }),
  z.object({ ...base, kind: z.literal("tool_end"), ...ToolCallEndFields }),
  z.object({ ...base, kind: z.literal("tool_progress"), ...ToolProgressFields }),
]);
export type ExecutionEvent = z.infer<typeof ExecutionEvent>;
export type ExecutionEventInput = ExecutionEvent extends infer E ? E extends ExecutionEvent ? Omit<E, "runId" | "seq" | "emittedAt"> : never : never;
export function parseExecutionEvent(value: unknown): ExecutionEvent | null {
  const parsed = ExecutionEvent.safeParse(value);
  return parsed.success ? parsed.data : null;
}
