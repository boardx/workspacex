/**
 * F160 `getTokenQuotas` -- read use case for the entire "Member Quotas" tab.
 *
 * All three summary card numbers are derived here, **never on the frontend**: allocated / unallocated /
 * overspend-warning count. Computing them on the frontend would duplicate the 85% threshold across
 * both the frontend and quota enforcement (F162) -- this repo has already been bitten five times by
 * declaring the same fact in two places.
 */
import type { OrgId } from "../../domain/org-id";
import type { TokenQuotaRepository } from "./token-quota-ports";

/**
 * Threshold for "overspend warning": used >= 85% of personal quota.
 *
 * ⚠ Single source of truth. The prototype (three cards in `lib/mock/admin.ts`) wrote "used > 85%",
 * and `admin-limits.ts` also uses 85 for member-level downgrade -- F162 **must import this constant**
 * and must not hardcode 0.85 again in limit rules.
 */
export const OVERSPEND_WARNING_RATIO = 0.85;

export interface GetTokenQuotasDeps {
  readonly repo: TokenQuotaRepository;
}

export interface GetTokenQuotasOutput {
  readonly orgBudget: number | null;
  readonly allocated: number;
  readonly unallocated: number | null;
  readonly orgUsed: number;
  readonly overspendCount: number;
  readonly members: readonly {
    readonly userId: string;
    readonly displayName: string;
    readonly email: string;
    readonly orgRole: string;
    readonly teamId: string | null;
    readonly monthlyLimit: number | null;
    readonly usedTokens: number;
  }[];
}

export async function getTokenQuotas(
  deps: GetTokenQuotasDeps,
  input: { readonly orgId: OrgId },
): Promise<GetTokenQuotasOutput> {
  const snapshot = await deps.repo.readSnapshot(input.orgId);

  // When no org quota is set, `unallocated` is also null, **not 0**: 0 would read in the UI as
  // "zero tokens left to allocate", whereas the real state is "nobody has set an org quota yet".
  const unallocated = snapshot.orgBudget === null ? null : snapshot.orgBudget - snapshot.allocated;

  // Members without an allocated quota (`monthlyLimit === null`) are excluded from overspend warnings: no limit means no baseline to exceed.
  // Their usage still counts toward `orgUsed` -- consumed tokens are consumed regardless of allocation.
  const overspendCount = snapshot.members.filter(
    (m) => m.monthlyLimit !== null && m.monthlyLimit > 0
      && m.usedTokens >= m.monthlyLimit * OVERSPEND_WARNING_RATIO,
  ).length;

  return {
    orgBudget: snapshot.orgBudget,
    allocated: snapshot.allocated,
    unallocated,
    orgUsed: snapshot.orgUsed,
    overspendCount,
    members: snapshot.members,
  };
}
