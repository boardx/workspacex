/**
 * `UpsertParticipantRoster` (F15 / UC-1.3) -- batch invite by email/phone and assign one of four roles.
 *
 * ## Partial success is a **first-class return shape**, not an error
 *
 * Contract E3 verbatim: "flag malformed/duplicate items individually and allow fixing and
 * resubmitting; **do not fail the entire batch or silently drop items**". Hence `out` has all
 * three buckets (created / deduped / invalid), and `err` has **no** "batch failed" code.
 * Throwing on the whole batch would force a facilitator pasting 40 phone numbers to start over on one typo.
 *
 * ## Masking is generated at this layer, and **masking is not de-identification**
 *
 * `masked` is for UI display (`138 •••• 2049`). It is stored alongside the raw value because UI
 * always displays it, and computing it on the fly would scatter masking rules across every read path.
 * ⚠ The raw value is still stored in a plaintext column: phone storage format is domain.md `[TBD A]`
 *   (reversible encryption vs hash-only), **undecided**. No key scheme is invented here; see migration 0025 header.
 */
import { normalizeEmail } from "../../domain/auth/registration";
import {
  identityChoiceOf,
  newParticipantId,
  projectRoleOf,
  type ParticipantIdentityChoice,
} from "../../domain/auth/invite-link";
import type { OrgId } from "../../domain/org-id";
import { assertCanManageInviteLinks, type InviteLinkActor } from "./invite-link-authz";
import type {
  ParticipantRosterRepository,
  UpsertParticipantInput,
} from "./invite-link-ports";

export interface UpsertRosterDeps {
  readonly roster: ParticipantRosterRepository;
}

export interface UpsertRosterInput extends InviteLinkActor {
  readonly orgId: OrgId;
  readonly projectId: string;
  /** Array split from "emails or phone numbers, comma-separated". */
  readonly recipients: readonly string[];
  readonly identity: ParticipantIdentityChoice;
  readonly groupId?: string | null;
}

export interface RosterEntryOutput {
  readonly participantId: string;
  readonly masked: string;
  readonly identity: ParticipantIdentityChoice;
  readonly projectRole: ReturnType<typeof projectRoleOf>;
  readonly groupId: string | null;
}

export interface UpsertRosterOutput {
  readonly created: readonly RosterEntryOutput[];
  readonly deduped: readonly string[];
  readonly invalid: readonly { readonly value: string; readonly reason: string }[];
}

/**
 * Phone normalization: keep digits only.
 *
 * ⚠ Deliberately **does not parse country codes** (+86 / 0086 / 86). That requires a numbering
 *   library, and this phase has not decided which one to use (uc-1-2's SMS provider is also `[TBD]`).
 *   Digits-only means `+8613800002049` and `8613800002049` match as the same person while
 *   `13800002049` is another -- **not ideal**, but a predictable rule that can be pinned by
 *   assertions; a half-baked country-code parser would work on some prefixes and silently merge
 *   two different people on others.
 *
 * ⚠ **Exported rather than private**: F12 (`join-by-group-link.ts`) must normalize participant-
 *   entered phone numbers into the **same form** as the persisted `contact` here to match the
 *   roster. Both must share this function -- this repo has already drifted five times from
 *   "declaring the same fact in two places", and a second hand-rolled normalizer would be the sixth
 *   (a slight charset discrepancy would treat "13800002049" and "+86-138-0000-2049" as two people).
 */
export function normalizePhone(raw: string): string {
  return raw.replace(/\D/g, "");
}

/**
 * `138 •••• 2049`: keep first 3 and last 4 digits. Numbers shorter than 7 digits are fully masked.
 *
 * ⚠ **Exported rather than private**: F13 `review-join-application.ts` (approving an application
 *   into the roster) must generate the same mask format, for the same reason `normalizePhone` is
 *   exported -- a second hand-rolled masker would be the sixth candidate for this repo's recurring
 *   "same fact declared in two places" drift.
 */
export function maskPhone(digits: string): string {
  if (digits.length < 7) return "•".repeat(digits.length);
  return `${digits.slice(0, 3)} •••• ${digits.slice(-4)}`;
}

/** `zh••@example.com`: keep the first 2 characters of the local part. */
function maskEmail(email: string): string {
  const at = email.indexOf("@");
  const local = email.slice(0, at);
  const head = local.slice(0, 2);
  return `${head}${"•".repeat(Math.max(local.length - head.length, 1))}${email.slice(at)}`;
}

/**
 * Whether a recipient is an email, a phone number, or malformed.
 *
 * ⚠ The heuristic is intentionally simple and **explicit**: contains `@` ⇒ validate as email;
 *   otherwise 7–15 digits after stripping non-digits ⇒ validate as phone; neither ⇒ invalid.
 *   E.164 max is 15 digits; min 7 is the shortest domestic dialable length.
 *   Hiding this in a regex elsewhere would only leave the next person staring at `invalid` with no idea why.
 */
function classify(raw: string): UpsertParticipantInput | { readonly reason: string } {
  const value = raw.trim();
  if (value === "") return { reason: "EMPTY" };
  if (value.includes("@")) {
    // One `@`, non-empty on both sides, right side has a dot not at the start/end. Not aiming for RFC 5322:
    // the real test is whether the email can be delivered, which waits until MailSender exists (same as F10).
    if (!/^[^@\s]+@[^@\s.]+(\.[^@\s.]+)+$/.test(value)) return { reason: "MALFORMED_EMAIL" };
    const email = normalizeEmail(value);
    return {
      participantId: newParticipantId(),
      contactKind: "email",
      contact: email,
      masked: maskEmail(email),
      projectRole: "member",
      groupId: null,
    };
  }
  const digits = normalizePhone(value);
  if (digits.length < 7 || digits.length > 15) return { reason: "MALFORMED_PHONE" };
  return {
    participantId: newParticipantId(),
    contactKind: "phone",
    contact: digits,
    masked: maskPhone(digits),
    projectRole: "member",
    groupId: null,
  };
}

export async function upsertParticipantRoster(
  deps: UpsertRosterDeps,
  input: UpsertRosterInput,
): Promise<UpsertRosterOutput> {
  assertCanManageInviteLinks(input);

  const projectRole = projectRoleOf(input.identity);
  const groupId = input.groupId ?? null;

  const invalid: { value: string; reason: string }[] = [];
  const rows: UpsertParticipantInput[] = [];
  /** Duplicates within the same batch go into `deduped` on the second occurrence—don't wait for the DB (which only reports one conflict). */
  const seen = new Map<string, string>();
  const dedupedInBatch: string[] = [];

  for (const raw of input.recipients) {
    const c = classify(raw);
    if ("reason" in c) {
      invalid.push({ value: raw, reason: c.reason });
      continue;
    }
    if (seen.has(c.contact)) {
      dedupedInBatch.push(raw);
      continue;
    }
    seen.set(c.contact, raw);
    rows.push({ ...c, projectRole, groupId });
  }

  const result = await deps.roster.upsert(input.orgId, input.projectId, input.actorId, rows);

  return {
    created: result.created.map((r) => ({
      participantId: r.participantId,
      masked: r.masked,
      // ⚠ Derived from `projectRole` instead of storing identity in a separate column. See domain/auth/invite-link.ts.
      identity: identityChoiceOf(r.projectRole),
      projectRole: r.projectRole,
      groupId: r.groupId,
    })),
    // In-batch duplicates + already in DB: both count as "raw values deduped by A2".
    // ⚠ The repository returns the **normalized** contact (all it knows); map it back to the raw input here—
    //   the UI needs to flag "this entry is a duplicate" on the exact line the user pasted; flagging `13800002049`
    //   when the user entered `+86 138-0000-2049` makes it impossible to find which line it was.
    deduped: [...dedupedInBatch, ...result.deduped.map((c) => seen.get(c) ?? c)],
    invalid,
  };
}
