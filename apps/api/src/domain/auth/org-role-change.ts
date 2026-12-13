/**
 * Decision rules for organization role changes (member-role-management delta) -- pure, no I/O.
 *
 * Both org-level (`setOrgMemberRole`, org admin) and platform-level (`setPlatformMemberOrgRole`,
 * platform superuser) mutate `org_memberships.org_role` and must share this single rule:
 * platform ops cannot bypass it either, since an adminless org is equally broken for ops.
 *
 * Sole hard block: never demote the last remaining admin (`last-admin`).
 * - Self-demotion is allowed as long as another admin remains.
 * - Setting the same role is an idempotent `no-op` (caller echoes `previousOrgRole === orgRole`).
 *
 * ⚠ `adminCount` includes the target member: if target is `admin` and `adminCount <= 1`, they
 *   are the last one. The repository must lock admin rows inside the same transaction before
 *   counting, otherwise two admins demoting each other concurrently would leave zero admins.
 */
import type { OrgRole } from "@repo/contracts/identity";
import type { z } from "zod";

export type OrgRoleValue = z.infer<typeof OrgRole>;

export type OrgRoleChangeDecision =
  | { readonly kind: "apply" }
  | { readonly kind: "no-op" }
  | { readonly kind: "last-admin" };

export function decideOrgRoleChange(input: {
  readonly currentRole: OrgRoleValue;
  readonly nextRole: OrgRoleValue;
  readonly adminCount: number;
}): OrgRoleChangeDecision {
  if (input.currentRole === input.nextRole) return { kind: "no-op" };
  if (input.currentRole === "admin" && input.adminCount <= 1) return { kind: "last-admin" };
  return { kind: "apply" };
}
