import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { PaidAdsCandidateInput, PaidAdsCandidateOutput } from "../src/paid-ads-candidate";

const require = createRequire(import.meta.url);
const script = "../../../skills/work-paid-ads-candidate/paid-ads/scripts/reconcile.cjs";
const { reconcileCampaignEnvelope } = require(script) as { reconcileCampaignEnvelope: (input: unknown) => unknown };
const ref = (sourceId: string) => ({ sourceId, versionId: "v1", sha256: "a".repeat(64), anchor: "plan" });
const cap = { currency: "USD", limitMinor: 1200, source: ref("cap") };
const reserve = { currency: "USD", amountMinor: 200, source: ref("reserve") };
const search = { lineId: "search", channel: "fixture-search", currency: "USD", dailyMinor: 100, plannedDays: 5, source: ref("search") };
const social = { lineId: "social", channel: "fixture-social", currency: "USD", dailyMinor: 100, plannedDays: 5, source: ref("social") };
const input = {
  syntheticOnly: true, scope: { projectId: "p", campaignRef: "fixture", intent: "review-synthetic-paid-campaign-envelope" },
  cap, reserve, allocations: [search, social],
};
const run = (changes = {}) => PaidAdsCandidateOutput.parse(reconcileCampaignEnvelope(PaidAdsCandidateInput.parse({ ...input, ...changes })));

it("packages the exact tested arithmetic method", () => {
  const pack = JSON.parse(readFileSync(new URL("../../../skills/starter-packs/work-paid-ads/0.1.0.json", import.meta.url), "utf8"));
  const method = pack.skills[0].files.find(({ path }: { path: string }) => path === "scripts/reconcile.cjs");
  expect(pack.skills[0].semanticVersion).toBe("0.1.0");
  expect(Buffer.from(method.contentBase64, "base64")).toEqual(readFileSync(require.resolve(script)));
});

it("reconciles allocations and reserve exactly at the cap and holds for review", () => {
  expect(run()).toMatchObject({
    humanReviewRequired: true, reserve, cap,
    allocations: [{ subtotalMinor: 500, source: search.source }, { subtotalMinor: 500, source: social.source }],
    channelTotals: [{ channel: "fixture-search", knownSubtotalMinor: 500 }, { channel: "fixture-social", knownSubtotalMinor: 500 }],
    reconciliation: { state: "within-declared-cap-for-review", totalPlannedMinor: 1200, remainingMinor: 0, knownExcessMinor: 0 },
    unresolvedLineIds: [],
  });
});

it("does not report budget headroom with unknown inputs but preserves explicit zero", () => {
  expect(run({ allocations: [search, { ...social, dailyMinor: null }] })).toMatchObject({
    reconciliation: { state: "insufficient-budget-evidence", knownLowerBoundMinor: 700, totalPlannedMinor: null, remainingMinor: null },
    channelTotals: [{}, { channel: "fixture-social", knownSubtotalMinor: 0, unresolvedLines: 1 }],
    allocations: [{}, { subtotalMinor: null }], unresolvedLineIds: ["social"],
  });
  expect(run({ reserve: { ...reserve, amountMinor: 0 }, allocations: [search, { ...social, dailyMinor: 0 }] })).toMatchObject({
    reserveUnknown: false, allocations: [{}, { subtotalMinor: 0 }],
    reconciliation: { state: "within-declared-cap-for-review", totalPlannedMinor: 500, remainingMinor: 700 },
  });
});

it("reports a definitive cap excess when the known floor already crosses it", () => {
  expect(run({ cap: { ...cap, limitMinor: 300 }, reserve: { ...reserve, amountMinor: null }, allocations: [search, { ...social, dailyMinor: null }] }))
    .toMatchObject({ reserveUnknown: true, reconciliation: {
      state: "known-cap-exceeded", knownLowerBoundMinor: 500, knownExcessMinor: 200, totalPlannedMinor: null, remainingMinor: null,
    } });
});

it("sums separately declared lines in the same channel without counting either twice", () => {
  const output = run({ allocations: [search, { ...social, channel: "fixture-search", dailyMinor: 75, plannedDays: 2 }] });
  expect(output.channelTotals).toEqual([{ channel: "fixture-search", knownSubtotalMinor: 650, unresolvedLines: 0 }]);
  expect(output.reconciliation.totalPlannedMinor).toBe(850);
});

it.each([
  [{ allocations: [search, search] }, "S056_DUPLICATE_BUDGET_LINE"],
  [{ allocations: [search, { ...social, currency: "CNY" }] }, "S056_INCOMPATIBLE_CURRENCY"],
  [{ reserve: { ...reserve, currency: "CNY" } }, "S056_INCOMPATIBLE_CURRENCY"],
])("declines misleading aggregation inputs (%j)", (changes, code) => {
  expect(() => run(changes)).toThrow(code);
});

it("does not accept provider actions, targeting or asserted authority", () => {
  expect(() => run({ launchCampaign: true })).toThrow();
  expect(() => run({ targetAudience: [] })).toThrow();
  expect(() => run({ syntheticOnly: false })).toThrow();
  expect(PaidAdsCandidateOutput.safeParse({ ...run(), authorized: true }).success).toBe(false);
});
