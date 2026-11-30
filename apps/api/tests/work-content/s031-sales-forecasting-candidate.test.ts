import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { SalesForecastingCandidateInput, SalesForecastingCandidateOutput } from "@repo/contracts/sales-forecasting-candidate";

const require = createRequire(import.meta.url);
const script = "../../../../skills/work-sales-forecasting-candidate/forecasting/scripts/estimate.cjs";
const { estimate } = require(script) as { estimate: (input: unknown) => unknown };
const source = (versionId: string) => ({ versionId, sha256: "a".repeat(64) });
const scope = { projectId: "synthetic", periodId: "period", jurisdiction: "US", currency: "USD" };
const opportunity = { opportunityId: "one", stage: "qualified", amountMinor: 101, currency: "USD", anchor: "opp-L1" };
const snapshot = { source: source("snapshot"), periodId: scope.periodId, opportunities: [opportunity] };
const policy = { source: source("policy"), jurisdiction: "US", probabilities: [
  { stage: "qualified", probabilityBasisPoints: 5000, anchor: "stage-L1" },
  { stage: "committed", probabilityBasisPoints: 10000, anchor: "stage-L2" },
] };
const run = (extra = {}) => SalesForecastingCandidateOutput.parse(estimate(SalesForecastingCandidateInput.parse({
  syntheticOnly: true, intent: "estimate-weighted-pipeline", scope, snapshot, policy, ...extra,
})));

it("runs the exact 1.1.0 packaged method", () => {
  const { skills: [skill] } = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-sales-forecasting/1.1.0.json", import.meta.url), "utf8"));
  expect(skill.semanticVersion).toBe("1.1.0");
  const code = skill.files.find(({ path }: { path: string }) => path === "scripts/estimate.cjs");
  expect(Buffer.from(code.contentBase64, "base64")).toEqual(readFileSync(require.resolve(script)));
});

it("rounds line weights in minor units and treats an explicit zero as observed", () => {
  expect(run({ snapshot: { ...snapshot, opportunities: [opportunity, { ...opportunity, opportunityId: "two", amountMinor: 0 }] } })).toMatchObject({
    humanDecisionRequired: true,
    artifact: { knownWeightedSubtotalMinor: 51, pipelineEstimateMinor: 51,
      rows: [{ weightedMinor: 51, policyAnchor: "stage-L1", sourceAnchor: "opp-L1" }, { weightedMinor: 0, status: "weighted" }] },
    unknowns: [], validation: { coverageComplete: true },
  });
});

it("withholds a full total for missing rates, amounts and currencies, while retaining the known subtotal", () => {
  expect(run({ snapshot: { ...snapshot, opportunities: [
    opportunity, { ...opportunity, opportunityId: "two", stage: "proposal" },
    { ...opportunity, opportunityId: "three", amountMinor: null },
    { ...opportunity, opportunityId: "four", currency: "CNY" },
    { ...opportunity, opportunityId: "five", currency: null },
  ] } })).toMatchObject({
    artifact: { knownWeightedSubtotalMinor: 51, pipelineEstimateMinor: null, rows: [
      { status: "weighted" }, { status: "probability-unknown", policyAnchor: null }, { status: "amount-unknown" },
      { status: "currency-mismatch" }, { status: "currency-unknown" },
    ] },
    unknowns: ["two", "three", "four", "five"], riskFlags: ["incomplete-pipeline", "mixed-currency"],
  });
});

it("blocks foreign overlays and holds empty snapshots rather than treating them as zero", () => {
  expect(run({ scope: { ...scope, jurisdiction: "CN" } })).toMatchObject({ summary: "blocked-overlay", artifact: { rows: [], pipelineEstimateMinor: null } });
  expect(run({ snapshot: { ...snapshot, opportunities: [] } })).toMatchObject({
    artifact: { knownWeightedSubtotalMinor: null, pipelineEstimateMinor: null }, validation: { coverageComplete: false },
  });
  expect(() => run({ scope: { ...scope, periodId: "other" } })).toThrow("S031_PERIOD_MISMATCH");
  expect(() => run({ snapshot: { ...snapshot, opportunities: [opportunity, opportunity] } })).toThrow("S031_DUPLICATE_ROW");
});
