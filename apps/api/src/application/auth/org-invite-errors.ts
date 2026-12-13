/**
 * F10 error surface -- one class carrying a member of contract `orgAdmin.OrgAdminError`.
 *
 * One class instead of one per code: same rationale as `AuthError` (see errors.ts) -- the interface
 * layer maps them to the same response shape; splitting into separate classes invites separate `catch`
 * blocks, and the day "token not found" and "token already redeemed" produce different responses,
 * V10 is broken.
 *
 * ⚠ The code itself is a **closed enum from the contract**, not a free-form string.
 * `all-exceptions.filter.ts` re-parses with `OrgAdminError` before placing it in the response body,
 * so even if something else were smuggled in here, it could never reach the client.
 */
import { orgAdmin as OA } from "@repo/contracts";
import type { z } from "zod";

export type OrgAdminReasonCode = z.infer<typeof OA.OrgAdminError>;

export class OrgAdminError extends Error {
  readonly reasonCode: OrgAdminReasonCode;

  constructor(reasonCode: OrgAdminReasonCode) {
    // Message goes to logs only (`lint-error-leak` forbids the interface layer from reading `.message`).
    super(reasonCode);
    this.reasonCode = reasonCode;
    this.name = "OrgAdminError";
  }
}
