/**
 * Pure decision rule for proactive AI speech -- single computation point (chat bundle
 * `domain.md` I-19, uc-8-2 UC-10 / Rule 1 / AC4 / E1d).
 *
 * ## Core invariant: missing source returns cleanly without speaking (not an error)
 *
 * Per contract `agentProactiveSpeak`, throwing `NO_SOURCE` would tempt upstream callers to
 * catch and emit a fallback message. Instead, both "opted out" and "no source" return
 * `{ emitted: false, reason: "no-source" }` as normal non-error outcomes; `CONTEXT_API_UNAVAILABLE`
 * is reserved solely for context-fetch failures.
 *
 * ## Check order: opt-in switch before source availability
 *
 * When `agentOptedIn === false`, return early before inspecting `hasSource` (A5: opted-out
 * agents only speak when `@`-mentioned). Contract `reason` currently only defines `"no-source"`,
 * so we return it without inventing an uncontracted enum value.
 */
import type { z } from "zod";
import { chat as C } from "@repo/contracts";

export type ProactiveSpeakResult = z.infer<typeof C.operations.agentProactiveSpeak.out>;

export interface ProactiveSpeechDecisionInput {
  /** Whether proactive interjection is enabled for this agent (default on per Rule 1). */
  readonly agentOptedIn: boolean;
  /** Whether the Context API returned usable evidence for this turn. */
  readonly hasSource: boolean;
}

export interface ProactiveSpeechDecision {
  readonly emitted: boolean;
  readonly reason: "no-source" | null;
}

/**
 * Pure decision: given opt-in state and source availability, returns whether to emit.
 * Does not generate `messageId` — message creation is the application layer's responsibility.
 */
export function decideProactiveSpeech(
  input: ProactiveSpeechDecisionInput,
): ProactiveSpeechDecision {
  // A5: opted-out agents only speak when @-mentioned; this function handles proactive turns only.
  if (!input.agentOptedIn) return { emitted: false, reason: "no-source" };
  if (!input.hasSource) return { emitted: false, reason: "no-source" };
  return { emitted: true, reason: null };
}
