/**
 * F160 -- two write use cases: set a member's monthly quota / set the org's monthly quota.
 *
 * Both are intentionally thin: the real invariants (I-Q1 sum of member quotas <= org quota, and
 * lowering org quota cannot go below already allocated) must run inside the **same transaction**
 * as the write, so they live in the repository's `SELECT ... FOR UPDATE`, not in this layer.
 * Lifting validation up here would create a classic read-check-write race where two admins raising
 * quotas concurrently both pass, over-allocating while each request looks completely normal.
 *
 * This layer enforces **ordering**: verify the target is a member of this org before writing.
 * Setting a quota for an outsider must return `MEMBER_NOT_FOUND` rather than inserting an orphan row.
 */
import type { OrgId } from "../../domain/org-id";
import { MemberNotFoundError, type TokenQuotaRepository } from "./token-quota-ports";

export interface SetMemberTokenQuotaDeps {
  readonly repo: TokenQuotaRepository;
}

export interface SetMemberTokenQuotaOutput {
  readonly userId: string;
  readonly monthlyLimit: number;
  readonly allocated: number;
  readonly unallocated: number | null;
}

export async function setMemberTokenQuota(
  deps: SetMemberTokenQuotaDeps,
  input: {
    readonly orgId: OrgId;
    readonly userId: string;
    readonly monthlyLimit: number;
    readonly actorUserId: string;
  },
): Promise<SetMemberTokenQuotaOutput> {
  if (!(await deps.repo.isOrgMember(input.orgId, input.userId))) throw new MemberNotFoundError();

  const { allocated, orgBudget } = await deps.repo.setMemberQuota(input.orgId, {
    userId: input.userId,
    monthlyLimit: input.monthlyLimit,
    updatedBy: input.actorUserId,
  });

  return {
    userId: input.userId,
    monthlyLimit: input.monthlyLimit,
    allocated,
    unallocated: orgBudget === null ? null : orgBudget - allocated,
  };
}

export interface SetOrgTokenBudgetOutput {
  readonly orgBudget: number;
  readonly allocated: number;
  readonly unallocated: number;
}

export async function setOrgTokenBudget(
  deps: SetMemberTokenQuotaDeps,
  input: { readonly orgId: OrgId; readonly monthlyBudget: number; readonly actorUserId: string },
): Promise<SetOrgTokenBudgetOutput> {
  const { allocated } = await deps.repo.setOrgBudget(input.orgId, {
    monthlyBudget: input.monthlyBudget,
    updatedBy: input.actorUserId,
  });
  return {
    orgBudget: input.monthlyBudget,
    allocated,
    unallocated: input.monthlyBudget - allocated,
  };
}
