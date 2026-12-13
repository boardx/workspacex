/**
 * Domain rules for `GuestIdentity` (F12 / UC-1.2 no-registration entry) -- innermost layer,
 * pure functions, no DB or HTTP.
 *
 * ## Why this file is nearly empty
 *
 * I-19 (create identity only when token is valid AND phone is on the roster) and I-18 (do
 * not create a user account) are properties of a sequence of writes (exactly-once, single
 * transaction, conditional UPDATE), which pure functions cannot enforce. They are asserted
 * where they live: inside the transaction in `pg-join-repository.ts`, verified by
 * `tests/auth/join-token-phone-roster.test.ts` and `join-no-account-created.test.ts`.
 * This file holds only write-free logic: ID generation and display alias formatting.
 */
import { randomBytes } from "node:crypto";

/** Guest identity ID. Shares the same actor ID space as regular accounts (`domain.md` `GuestIdentity`). */
export function newGuestIdentityId(): string {
  return `gi-${randomBytes(12).toString("hex")}`;
}

/**
 * Display alias -- `domain.md [TBD D]`: generation rule not yet finalized.
 *
 * ⚠ This is a predictable, testable placeholder ("Guest" + last 4 digits of phone), not a
 *   final ruling on [TBD D]: once the rule is decided, only this function body changes.
 * ⚠ Uses only the last 4 digits (omitting the first 3): `alias` appears in the attendance
 *   roster visible to other members. Going further than I-22 (no full phone numbers), we
 *   avoid masked formats so it never resembles a full phone number variant.
 */
export function guestAliasFor(displayAlias: string | null, normalizedPhone: string): string {
  if (displayAlias !== null && displayAlias.trim() !== "") return displayAlias;
  const tail = normalizedPhone.slice(-4).padStart(4, "0");
  return `访客${tail}`;
}
