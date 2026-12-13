/**
 * Enter via an invite link (F15's **reverse assertion surface**).
 *
 * F15's `user_visible_behavior` has two claims that can only be proven by "using it once":
 *   · "A one-time link becomes invalid once used, and `invite_link.used_by` records the user and timestamp" (I-11)
 *   · "Links can be revoked individually or via [Reset All]" -- the **entire** point of revoking is that subsequent use fails
 *
 * A write-only implementation could turn both claims green: issuance inserts a row and revoke
 * sets `revoked_at`, yet nothing ever checks those two columns. The redemption path therefore
 * belongs to F15, **not** F16.
 *
 * ## What this does **not** do: create `GuestIdentity` / `project_memberships`
 *
 * Registration-free entry (UC-1.2 / F16) performs the four-quadrant check ("valid token ∧ phone
 * in this session's roster"), creates a guest identity, and does not create an account (I-18/I-19).
 * That belongs to F16. This function stops at "exchange token for a server-recorded grant" --
 * the **grant itself** is F15's output; what to build from it is the next feature's job.
 * ⇒ Returns `InviteLinkGrant` without inserting any membership row. Stated explicitly here rather
 * than leaving the next person to infer it from the gap.
 */
import { USABILITY_REASON_TO_CODE } from "../../domain/auth/invite-link";
import { OrgAdminError } from "./org-invite-errors";
import type { InviteLinkGrant, InviteLinkRepository } from "./invite-link-ports";

export interface ConsumeInviteLinkDeps {
  readonly repo: InviteLinkRepository;
  readonly now?: () => Date;
}

export interface ConsumeInviteLinkUseCaseInput {
  /** ⚠ `null` / empty string = request omitted `?t=` entirely. See below: that has a **dedicated code**. */
  readonly token: string | null;
  readonly principalId: string;
}

export async function consumeInviteLink(
  deps: ConsumeInviteLinkDeps,
  input: ConsumeInviteLinkUseCaseInput,
): Promise<InviteLinkGrant> {
  /**
   * Other half of I-10: "entry requests without a token are always rejected".
   *
   * ⚠ Uses `LINK_TOKEN_REQUIRED` rather than `INVITE_NOT_FOUND`, which does not conflict with V10:
   *   V10 prevents someone **probing with a token** from distinguishing "not found / revoked / used / expired" --
   *   those four are indeed handled below. "You didn't pass a token at all" leaks nothing about
   *   any token; it only reflects the caller's own request shape. That is why the contract gives it a separate code.
   */
  if (input.token === null || input.token === "") throw new OrgAdminError("LINK_TOKEN_REQUIRED");

  const result = await deps.repo.consume({
    token: input.token,
    principalId: input.principalId,
    now: (deps.now ?? (() => new Date()))(),
  });

  if (result.ok) return result.grant;

  /**
   * ⚠ The distinction between "not found" and the other three is **dropped here**: `not-found`
   *   maps to `INVITE_NOT_FOUND`, while revoked / expired / used each have their own code --
   *   that is how the contract splits them (E1 says to **render** the three codes as the same
   *   message, not merge them into one code).
   *   Having a separate code for "not found" is not an oracle: both "not found" and "exists but
   *   revoked" return a failure containing no project name, group number, or member info, and
   *   participants see the exact same message.
   */
  if (result.reason === "not-found") throw new OrgAdminError("INVITE_NOT_FOUND");
  throw new OrgAdminError(USABILITY_REASON_TO_CODE[result.reason]);
}
