import { TeamEntitlement } from "@repo/contracts/billing-team";
import type { TenantSession } from "../../application/ports/database.port";
import { creditDecimal, creditHundredths } from "../../application/billing/credit-consumption";
import { EnterpriseError } from "../../application/billing/enterprise-ports";
import type { OrgId } from "../../domain/org-id";
import { BILLING_ACCOUNTING_GENERATION as generation } from "../../domain/billing/billing-generation";
import { requireActivePricingEpoch } from "./personal-pricing-epoch";
import { assertNoPaidTeam } from "./enterprise-no-paid-team";
import { welcomeGrantSnapshot, type WelcomeRow } from "./welcome-credit-periods";

type TeamWallet = {
  balance: string;
  total_purchased: string;
  total_granted: string;
  updated_at: Date;
  has_subscription: boolean;
} & ({ period_id: null } | ({ period_id: string } & WelcomeRow));

/** Actual read model for the no-paid-Team lane; never invent subscription facts. */
export async function enterpriseSummary(s: TenantSession, orgId: OrgId, planVersion: number, memberCount: number, plan: "ordinary" | "enterprise") {
  await requireActivePricingEpoch(s);
  await assertNoPaidTeam(s, orgId);
  const now = (await s.query<{at: Date}>("SELECT now() AS at")).rows[0]!.at;
  // One statement keeps the wallet and its unique welcome period on the same snapshot.
  const row = (await s.query<TeamWallet>(`SELECT w.balance::text, w.total_purchased::text, w.total_granted::text, w.updated_at,
      p.period_id, p.plan_ref, p.period_start, p.period_end, p.expired_at, p.granted_hundredths::text, p.remaining_hundredths::text,
      EXISTS (SELECT 1 FROM credit_subscription_periods sub WHERE sub.wallet_id=w.wallet_id
        AND sub.source_kind='subscription' AND sub.expired_at IS NULL AND sub.remaining_hundredths>0) AS has_subscription
    FROM credit_wallets w LEFT JOIN credit_subscription_periods p
      ON p.wallet_id=w.wallet_id AND p.source_kind='welcome' AND p.expired_at IS NULL
    WHERE w.owner_type='team' AND w.owner_id=$1`, [orgId])).rows[0];
  if (row?.has_subscription) throw new EnterpriseError("dependency_unavailable");

  const welcome = row?.period_id ? row : null;
  const welcomeCreditGrant = welcome ? welcomeGrantSnapshot(welcome, now) : undefined;
  // Expiry may not have posted to the ledger yet. Project it without writing on a directory read.
  const raw = creditHundredths(row?.balance ?? "0");
  const permanent = raw - BigInt(welcome?.remaining_hundredths ?? 0);
  const balance = welcomeCreditGrant?.status === "expired" ? permanent : raw;
  const asOf = now.toISOString();
  return TeamEntitlement.parse({
    orgId, generation, planVersion, asOf, licenseStatus: plan === "enterprise" ? "enterprise" : "none",
    memberCount, teamPayment: null, creditGrant: { status: "none", grant: null },
    ...(welcomeCreditGrant ? { welcomeCreditGrant } : {}),
    wallet: {
      ownerType: "team", ownerId: orgId, balance: Number(creditDecimal(balance)),
      permanentBalance: Number(creditDecimal(permanent)), subscriptionCredits: 0, subscriptionExpiresAt: null,
      totalPurchased: Number(row?.total_purchased ?? 0), totalGranted: Number(row?.total_granted ?? 0),
      updatedAt: row?.updated_at.toISOString() ?? asOf,
    },
    checkoutPending: false, paymentReviewRequired: false,
  });
}
