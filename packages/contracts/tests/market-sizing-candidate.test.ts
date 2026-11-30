import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { MarketSizingCandidateInput, MarketSizingCandidateOutput } from "../src/market-sizing-candidate";

const require = createRequire(import.meta.url);
const script = "../../../skills/work-market-sizing-candidate/market-sizing/scripts/calculate.cjs";
const { calculateMarketSize } = require(script) as { calculateMarketSize: (input: unknown) => unknown };
const basis = { currency: "USD", priceBasis: "nominal", taxBasis: "excl-tax", denominatorId: "annual-customer-spend" };
const marketDefinition = { ...basis, buyer: "synthetic accounts", offering: "synthetic subscription", geography: "fixture region", baseYear: 2026 };
const topEvidence = { sourceId: "customer-spend", versionId: "v3", sha256: "a".repeat(64), anchor: "summary", asOfYear: 2025 };
const bottomEvidence = { sourceId: "account-count", versionId: "v2", sha256: "b".repeat(64), anchor: "accounts", asOfYear: 2026 };
const top = { coverageKey: "region", evidence: topEvidence, basis, valueBasis: "end-customer-spend", annualMinor: 20000 };
const bottom = { coverageKey: "region", evidence: bottomEvidence, basis, accounts: 100, addressableBps: 5000, annualUnitsPerAccount: 2, priceMinorPerUnit: 60 };
const base = {
  scenarioId: "base", serviceableBps: 5000, attainableShareBps: 2000, horizonYears: 3,
  comparableMaxShareBps: 2000, shareJustification: null, evidence: "Synthetic channel constraints",
};
const upside = {
  ...base, scenarioId: "upside", serviceableBps: 9000, attainableShareBps: 4000,
};
const input = {
  syntheticOnly: true, marketKind: "product-or-service", marketDefinition,
  topDown: [top], bottomUp: [bottom], tolerancePct: 20,
  scopeDifferences: ["Survey includes customer segments omitted by the account list."],
  scenarios: [base, upside],
};
const run = (changes = {}) => MarketSizingCandidateOutput.parse(calculateMarketSize(MarketSizingCandidateInput.parse({ ...input, ...changes })));

it("packs the exact tested executable", () => {
  const pack = JSON.parse(readFileSync(new URL("../../../skills/starter-packs/work-market-sizing/0.1.0.json", import.meta.url), "utf8"));
  const method = pack.skills[0].files.find(({ path }: { path: string }) => path === "scripts/calculate.cjs");
  expect(pack.skills[0].semanticVersion).toBe("1.0.1");
  expect(Buffer.from(method.contentBase64, "base64")).toEqual(readFileSync(require.resolve(script)));
});

it("retains both TAMs without averaging and marks the midpoint-relative difference", () => {
  expect(run()).toMatchObject({
    topDownTamMinor: "20000", bottomUpTamMinor: "6000", verdict: "directional",
    reconciliation: { status: "unreconciled", gapBasisPoints: 10769, tolerancePct: 20 },
    scenarios: [
      { samRangeMinor: ["3000", "10000"], somRangeMinor: ["600", "2000"], notARevenueForecast: true },
      { samRangeMinor: ["5400", "18000"], somRangeMinor: null, shareStatus: "unsupported-share" },
    ],
    sources: [topEvidence, bottomEvidence], sourceAuthorityVerified: false, humanReviewRequired: true,
  });
});

it("keeps stale evidence visible and accepts bounded comparable and justified scenario inputs for review", () => {
  const stale = { ...top, annualMinor: 6500, evidence: { ...topEvidence, asOfYear: 2021 } };
  expect(run({ topDown: [stale], scopeDifferences: [], scenarios: [base, { ...upside, shareJustification: "Synthetic capacity evidence" }] }))
    .toMatchObject({
      reconciliation: { status: "reconciled", gapBasisPoints: 800 }, staleSourceIds: [topEvidence.sourceId],
      scenarios: [{ shareStatus: "declared-for-review" }, { shareStatus: "declared-for-review", somRangeMinor: ["2160", "2340"] }],
    });
});

it.each([
  [{ scopeDifferences: ["  "] }, "S167_SCOPE_DIFFERENCE_REQUIRED"],
  [{ topDown: [top, top] }, "S167_OVERLAPPING_COVERAGE"],
  [{ topDown: [{ ...top, valueBasis: "vendor-revenue" }] }, "S167_ILLEGAL_SUM"],
  [{ bottomUp: [{ ...bottom, basis: { ...basis, currency: "CNY" } }] }, "S167_INCOMPATIBLE_VALUE_BASIS"],
  [{ bottomUp: [{ ...bottom, basis: { ...basis, denominatorId: "vendor-revenue" } }] }, "S167_DENOMINATOR_MISMATCH"],
  [{ bottomUp: [{ ...bottom, evidence: { ...bottomEvidence, sha256: topEvidence.sha256 } }] }, "S167_METHODS_SHARE_SOURCE"],
  [{ bottomUp: [{ ...bottom, evidence: { ...bottomEvidence, asOfYear: 2027 } }] }, "S167_FUTURE_SOURCE"],
  [{ scenarios: [base, base] }, "S167_DUPLICATE_SCENARIO"],
])("refuses incompatible assumptions or scope (%j)", (changes, code) => {
  expect(() => run(changes)).toThrow(code);
});

it("refuses asserted authority, forecasts and other market templates", () => {
  expect(() => run({ approval: "yes" })).toThrow();
  expect(() => run({ revenueForecast: 40000 })).toThrow();
  expect(() => run({ marketKind: "real-estate-submarket" })).toThrow();
});
