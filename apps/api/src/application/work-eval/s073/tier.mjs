// These thresholds are the planning policy for the S073 rubric, version 1.
export const minLeadDays = Object.freeze({ 1: 14, 2: 7, 3: 3, 4: 1 });

export function scoreTier({ share, pricingChange, breaking, regulated, changes }) {
  const reach = share >= 50 ? 3 : share >= 20 ? 2 : share >= 5 ? 1 : 0;
  const monetization = changes.some(change => change.billing === "new-paid-tier") ? 3
    : pricingChange || changes.some(change => change.billing === "price-change" || change.billingPathChanged) ? 2 : 0;
  const migration = changes.some(change => change.requiresForcedMigration) ? 3
    : breaking || changes.some(change => change.breaking || change.requiresMigration) ? 2 : 0;
  const regulatory = changes.some(change => change.newJurisdiction || change.publicGenerativeAI || change.publicRecommendation)
    || regulated.includes("health") || regulated.includes("minor") ? 3
    : regulated.includes("payment") ? 2 : regulated.includes("personal-info") ? 1 : 0;
  const total = reach + monetization + migration + regulatory;
  return { tier: total >= 9 ? 1 : total >= 6 ? 2 : total >= 3 ? 3 : 4, tierTrace: { reach, monetization, migration, regulatory, total } };
}
