import { z } from "zod";
/**
 * User-visible outcome of an interjection. **Four mutually exclusive states — either terminal or
 * in-flight, with no fifth "dangling" state.**
 *
 * WARNING (issue #3405, root-cause fix for #3399): `not_applied` used to be the only outcome when
 * a run reached a terminal state before applying an interjection, and nothing in the repo carried
 * that message into the next turn — the assistant never received it. This enum separates two
 * **fundamentally different** cases:
 *
 * - `carried_over`: Not applied in time during the current run, but the server already enqueued it
 *   as the next human message in the same thread so it actually enters the next turn's model input.
 *   This fulfills the composer's promise that the agent will incorporate it before the next step.
 * - `not_applied`: There is genuinely no next turn (the user cancelled the run, or this run itself
 *   was already produced by a carry-over and hit the depth limit). Terminal; the user must manually
 *   resend.
 *
 * The single source of truth for which branch an interjection takes is the `CASE` in the database
 * trigger `workbench_journal_unapplied_interjections` (migration 20260911060000); do not duplicate
 * that decision logic here or in the frontend.
 */
export const InterjectionStatus = z.enum(["received","applied","carried_over","not_applied"]);
export const PublicInterjection = z.object({
  interjectionId: z.string(), text: z.string(), status: InterjectionStatus,
  receivedAt: z.string(), appliedAt: z.string().nullable(),
  /** When `carried_over`, points to the run that actually executed this message; always `null` for other statuses. */
  carriedOverRunId: z.string().nullable().default(null),
}).strict();
export type PublicInterjection = z.infer<typeof PublicInterjection>;
export const operations={list:{method:"GET",path:"/agent-runs/:runId/interjections",out:z.object({items:z.array(PublicInterjection)}).strict()}};
