/**
 * `BroadcastInvites` (F15 / UC-1.3) -- [Broadcast Invites] send in batch per roster.
 *
 * ## "Never present partial failure as whole-batch success" is the **entire point** of this use case
 *
 * Contract E4 / `PARTIAL_DELIVERY`: `delivered` and `failed` are returned **together**, and failed
 * items can be retried individually. Hence no `Promise.all` + single catch: that would swallow
 * everything after the first failure, leaving only "success" or "exception" with `failed` always
 * empty. Settle each item and record each outcome.
 *
 * ## Channels are injected, and the **default injected one fails**
 *
 * `SmsSender` / `MailSender` providers are `[TBD]` (contract `KNOWN_CONTRACT_GAPS.OA5`,
 * same as uc-1-2). Wiring a fake sender that "logs a line and returns success" would turn
 * `delivered` into an untestable lie -- F10's `sentAt` documented the same pitfall.
 * ⇒ When no sender is injected, **every item goes to `failed`** with `SMS_UNAVAILABLE` /
 *   `MAIL_UNAVAILABLE`. That is the truth: nothing can actually be sent yet. `last_sent_at`
 *   is only written for genuinely delivered items.
 */
import type { orgAdmin as C } from "@repo/contracts";
import type { z } from "zod";
import type { OrgId } from "../../domain/org-id";
import { assertCanManageInviteLinks, type InviteLinkActor } from "./invite-link-authz";
import type { ParticipantRosterRepository } from "./invite-link-ports";

/**
 * ⚠ **Derived, not restated**. The first version hand-wrote `"sms" | "email" | "both"`,
 * and `lint-contract-source` caught it immediately -- rightly so: the three values are a
 * placeholder shape in the contract (`KNOWN_CONTRACT_GAPS.OA5`: channels/templates undecided),
 * and when decided only the contract will change. A handwritten copy would drift, silently
 * hitting default if the contract adds `wechat`.
 */
export type BroadcastChannel = z.infer<typeof C.BroadcastChannel>;

export interface InviteSender {
  /** Throwing = this item was not sent. The implementation chooses what to throw; the use case records "failed, with this reason". */
  send(participantId: string, channel: Exclude<BroadcastChannel, "both">): Promise<void>;
}

export interface BroadcastInvitesDeps {
  readonly roster: ParticipantRosterRepository;
  /** See file header: not injected = nothing can be sent, reported honestly. */
  readonly sender?: InviteSender;
  readonly now?: () => Date;
}

export interface BroadcastInvitesInput extends InviteLinkActor {
  readonly orgId: OrgId;
  readonly projectId: string;
  readonly participantIds: readonly string[];
  readonly channel: BroadcastChannel;
}

export interface BroadcastInvitesOutput {
  readonly delivered: readonly string[];
  readonly failed: readonly { readonly id: string; readonly reason: string }[];
}

/** `both` expands into two real channels; others are a single channel each. */
function channelsOf(channel: BroadcastChannel): Exclude<BroadcastChannel, "both">[] {
  return channel === "both" ? ["sms", "email"] : [channel];
}

function unavailableReason(channel: Exclude<BroadcastChannel, "both">): string {
  return channel === "sms" ? "SMS_UNAVAILABLE" : "MAIL_UNAVAILABLE";
}

export async function broadcastInvites(
  deps: BroadcastInvitesDeps,
  input: BroadcastInvitesInput,
): Promise<BroadcastInvitesOutput> {
  assertCanManageInviteLinks(input);

  const channels = channelsOf(input.channel);
  const delivered: string[] = [];
  const failed: { id: string; reason: string }[] = [];

  for (const id of input.participantIds) {
    if (deps.sender === undefined) {
      // See file header. For `both`, report the first channel's unavailability -- reporting both would put the same person in `failed` twice,
      // whereas the contract's `failed` is a per-item retry list, one entry per person.
      failed.push({ id, reason: unavailableReason(channels[0] as Exclude<BroadcastChannel, "both">) });
      continue;
    }
    let ok = false;
    let reason = "";
    for (const ch of channels) {
      try {
        await deps.sender.send(id, ch);
        // `both` uses "delivered if any channel succeeds": requiring both to succeed
        // would keep a participant without an email out of `delivered` even though SMS reached their phone.
        ok = true;
      } catch (e) {
        reason = e instanceof Error ? e.message : unavailableReason(ch);
      }
    }
    if (ok) delivered.push(id);
    else failed.push({ id, reason: reason === "" ? unavailableReason(channels[0] as Exclude<BroadcastChannel, "both">) : reason });
  }

  // ⚠ Only write `last_sent_at` for genuinely delivered items. Writing it for failed ones would make
  // "Invitation not accepted · Sent N days ago" in the UI start counting from a broadcast that never went out.
  if (delivered.length > 0) {
    await deps.roster.markSent(
      input.orgId,
      input.projectId,
      delivered,
      (deps.now ?? (() => new Date()))(),
    );
  }

  return { delivered, failed };
}
