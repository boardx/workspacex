import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { TrendAlignmentCandidateInput, TrendAlignmentCandidateOutput } from "../src/trend-alignment-candidate";

const require = createRequire(import.meta.url);
const script = "../../../skills/work-trend-alignment-candidate/trend-analysis/scripts/align.cjs";
const { alignTrend } = require(script) as { alignTrend: (input: unknown) => unknown };
const evidence = { sourceId: "synthetic-snapshot", versionId: "v1", sha256: "a".repeat(64), anchor: "monthly-rates" };
const series = { seriesId: "fixture", measure: "selection rate", unit: "basis points", aggregation: "rate", frequency: "monthly", timezone: "UTC", evidence };
const window = { from: "2022-01", to: "2025-12" };
const months = Array.from({ length: 48 }, (_, index) => ({
  period: `${2022 + Math.floor(index / 12)}-${String(index % 12 + 1).padStart(2, "0")}`,
  value: index % 12 * 10 + (index < 24 ? 0 : 1000),
}));
const definitionBreak = { effectiveFrom: "2024-01", kind: "definition-change", evidence };
const input = { syntheticOnly: true, projectId: "p", question: "Align months for review", series, window, monthly: months, definitionBreaks: [] };
const run = (changes = {}) => TrendAlignmentCandidateOutput.parse(alignTrend(TrendAlignmentCandidateInput.parse({ ...input, ...changes })));

it("packages the exact tested executable", () => {
  const pack = JSON.parse(readFileSync(new URL("../../../skills/starter-packs/work-trend-alignment/0.1.0.json", import.meta.url), "utf8"));
  const method = pack.skills[0].files.find(({ path }: { path: string }) => path === "scripts/align.cjs");
  expect(pack.skills[0].semanticVersion).toBe("1.0.1");
  expect(Buffer.from(method.contentBase64, "base64")).toEqual(readFileSync(require.resolve(script)));
});

it("aligns same-month periods and preserves known zero without claiming persistence", () => {
  const report = run();
  expect(report).toMatchObject({
    preparationStatus: "comparisons-prepared", seasonalMethod: "yoy-only", persistence: "indeterminate", allowedAssertion: "omit",
    observations: { observedPeriods: 48, missingPeriods: [], to: "2025-12" },
  });
  expect(report.comparisons[0]).toMatchObject({ period: "2023-01", priorYearPeriod: "2022-01", currentValue: 0, priorYearValue: 0, delta: 0 });
  expect(report.comparisons).toHaveLength(36);
  expect(run({ monthly: months.slice().reverse() })).toEqual(report);
});

it("excludes the step change from the latest comparable segment", () => {
  const output = run({ definitionBreaks: [definitionBreak] });
  expect(output.comparableSegment).toMatchObject({ from: "2024-01", expectedPeriods: 24 });
  expect(output.comparisons).toHaveLength(12);
  expect(output.comparisons[0]).toMatchObject({ period: "2025-01", priorYearPeriod: "2024-01", delta: 0 });
  expect(output.comparisons.every(pair => pair.delta === 0)).toBe(true);
});

it("records missing source months and explicit nulls without filling either", () => {
  const partial = months.filter(row => row.period !== "2022-01")
    .map(row => row.period === "2022-02" ? { ...row, value: null } : row);
  const output = run({ monthly: partial });
  expect(output.observations.missingPeriods).toEqual(["2022-01", "2022-02"]);
  expect(output.comparisons).toHaveLength(34);
  expect(output.comparisons[0]?.period).toBe("2023-03");
});

it("withholds numerical comparisons for a short post-break segment or excessive missingness", () => {
  expect(run({ definitionBreaks: [{ ...definitionBreak, effectiveFrom: "2024-02" }] })).toMatchObject({
    preparationStatus: "insufficient-length", comparisons: [], seasonalMethod: "none",
  });
  expect(run({ monthly: months.slice(10) })).toMatchObject({ preparationStatus: "too-many-missing", comparisons: [] });
});

it.each([
  [{ monthly: [...months, months[0]] }, "S168_DUPLICATE_PERIOD"],
  [{ monthly: [...months, { period: "2026-02", value: 0 }] }, "S168_OBSERVATION_OUTSIDE_WINDOW"],
  [{ definitionBreaks: [{ ...definitionBreak, effectiveFrom: "2026-01" }] }, "S168_BREAK_OUTSIDE_WINDOW"],
  [{ definitionBreaks: [definitionBreak, definitionBreak] }, "S168_DUPLICATE_BREAK"],
  [{ window: { from: "2026-01", to: "2024-01" } }, "S168_INVALID_WINDOW"],
])("declines invalid time-domain inputs (%j)", (changes, code) => {
  expect(() => run(changes)).toThrow(code);
});

it("rejects unsupported forecasting fields, calendar modes and caller-supplied authority", () => {
  expect(() => run({ forecastPeriods: 3 })).toThrow();
  expect(() => run({ series: { ...series, timezone: "Asia/Shanghai" } })).toThrow();
  expect(() => run({ sourceAuthorityVerified: true })).toThrow();
});
