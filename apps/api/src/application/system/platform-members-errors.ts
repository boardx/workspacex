/**
 * Failure surface for the `platform-members` bundle -- a single class carrying a member of the
 * contract `platformMembers.PlatformMembersError`. Same rationale as `OrgAdminError` / `AuthError`
 * (see `auth/org-invite-errors.ts`): the interface layer maps them to a uniform response shape,
 * the code is a closed enum in the contract, and `all-exceptions.filter.ts` re-parses it before
 * writing to the response body.
 */
import { platformMembers as PM } from "@repo/contracts";
import type { z } from "zod";

export type PlatformMembersReasonCode = z.infer<typeof PM.PlatformMembersError>;

export class PlatformMembersError extends Error {
  readonly reasonCode: PlatformMembersReasonCode;

  constructor(reasonCode: PlatformMembersReasonCode) {
    // Message goes to logs only (`lint-error-leak` forbids the interface layer from reading `.message`).
    super(reasonCode);
    this.reasonCode = reasonCode;
    this.name = "PlatformMembersError";
  }
}
