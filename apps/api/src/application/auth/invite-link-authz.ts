/**
 * Single enforcement point for "only this project's facilitator can manage links and rosters".
 *
 * F15 has four write use cases (issue / bulk-send / revoke / set-roster) and two read use cases
 * with verbatim identical `pre`. Repeating `if (input.actorProjectRole !== "facilitator") throw`
 * across four files isn't just ugly duplication -- once `[TBD H]` (whether group leads and project
 * owners can revoke) is decided, someone will update three of the four and the missed one will
 * silently keep running the old rule without error.
 *
 * ⚠ The predicate itself lives in domain (`canManageInviteLinks`); this helper only maps it to contract codes.
 */
import { canManageInviteLinks } from "../../domain/auth/invite-link";
import { OrgAdminError } from "./org-invite-errors";

export interface InviteLinkActor {
  /**
   * Caller authenticated by the Guard.
   * ⚠ Never read from the request body -- that is forgeable, and the entire precondition here is "is facilitator".
   */
  readonly actorId: string;
  /** Caller's role **in this project**, resolved by identity and passed in. `null` = not in this project. */
  readonly actorProjectRole: string | null;
}

/**
 * ⚠ Two codes instead of one: "you are not in this project" and "you are in it, but not a
 *   facilitator" require different user actions, and the contract `err` array lists both.
 * ⚠ Does not conflict with "unified rendering of three codes for participants": that rule applies
 *   to **entry failure** (not leaking project existence), whereas callers here are already logged
 *   in and supplied the project id themselves.
 */
export function assertCanManageInviteLinks(actor: InviteLinkActor): void {
  if (canManageInviteLinks(actor.actorProjectRole)) return;
  throw new OrgAdminError(
    actor.actorProjectRole === null ? "NO_PROJECT_ROLE" : "PROJECT_ROLE_INSUFFICIENT",
  );
}
