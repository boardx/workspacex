import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { MetricDefinitionCandidateInput, MetricDefinitionCandidateOutput } from "../src/metric-definition-candidate";

const require = createRequire(import.meta.url);
const script = "../../../skills/work-metric-definition-candidate/metric-definition/scripts/define.cjs";
const { defineMetric } = require(script) as { defineMetric: (input: unknown) => unknown };
const evidence = { sourceId: "events", versionId: "schema-3", sha256: "4".repeat(64), anchor: "screen-events" };
const fields = [
  { key: "visit", kind: "identifier" },
  { key: "selected", kind: "integer", unit: "visits" },
  { key: "eligible", kind: "integer", unit: "visits" },
];
const input = {
  syntheticOnly: true,
  intent: "State the share of eligible visits that made a selection.",
  scope: { projectId: "p1", population: "eligible visits" },
  coordinate: { metricId: "selection-share", version: "1.2.0" },
  evidence,
  fields,
  calculation: { kind: "ratio", numerator: "selected", denominator: "eligible" },
  window: "iso-week-utc",
  ownerRef: "owner-candidate",
};
const run = (changes = {}) => MetricDefinitionCandidateOutput.parse(defineMetric(MetricDefinitionCandidateInput.parse({ ...input, ...changes })));

it("ships the same executable method in the immutable pack", () => {
  const pack = JSON.parse(readFileSync(new URL("../../../skills/starter-packs/work-metric-definition/0.1.0.json", import.meta.url), "utf8"));
  const method = pack.skills[0].files.find(({ path }: { path: string }) => path === "scripts/define.cjs");
  expect(pack.skills[0].semanticVersion).toBe("0.1.0");
  expect(Buffer.from(method.contentBase64, "base64")).toEqual(readFileSync(require.resolve(script)));
});

it("defines ratio, distinct count and sum as different operations with exact provenance", () => {
  expect(run()).toMatchObject({
    status: "pending-review", definition: {
      calculation: input.calculation, scope: input.scope, coordinate: input.coordinate, evidence,
      outputUnit: "ratio", window: "iso-week-utc", nullPolicy: "unknown", zeroDenominatorPolicy: "unknown",
    },
    unknowns: [], recommendedActions: ["review-draft-definition"], humanReviewRequired: true,
  });
  expect(run({ calculation: { kind: "distinct-count", key: "visit" } }).definition.outputUnit).toBe("count");
  expect(run({ calculation: { kind: "sum", field: "eligible" } }).definition.outputUnit).toBe("visits");
});

it("returns explicit unresolved fields, unit and owner without choosing substitute values", () => {
  expect(run({ fields: fields.slice(0, 2), ownerRef: null })).toMatchObject({
    status: "needs-input", definition: { outputUnit: null, ownerRef: null },
    unknowns: ["owner-unconfirmed", "source-field-missing"], validation: "declared-fields-incomplete",
  });
  expect(run({ fields: [...fields.slice(0, 2), { key: "eligible", kind: "integer" }] })).toMatchObject({
    status: "needs-input", definition: { outputUnit: null }, unknowns: ["source-unit-missing"],
  });
});

it.each([
  [{ fields: [...fields, fields[0]] }, "S166_DUPLICATE_FIELD"],
  [{ calculation: { kind: "ratio", numerator: "eligible", denominator: "eligible" } }, "S166_IDENTICAL_RATIO_FIELDS"],
  [{ calculation: { kind: "sum", field: "visit" } }, "S166_INCOMPATIBLE_FIELD_KIND"],
  [{ fields: [...fields.slice(0, 2), { key: "eligible", kind: "integer", unit: "people" }] }, "S166_INCOMPATIBLE_RATIO_UNITS"],
])("rejects conflicting calculation inputs (%j)", (changes, code) => {
  expect(() => run(changes)).toThrow(code);
});

it("rejects caller-supplied approval and arbitrary formulas", () => {
  expect(() => run({ approved: true })).toThrow();
  expect(() => run({ calculation: { kind: "sql", expression: "arbitrary expression" } })).toThrow();
  expect(() => run({ syntheticOnly: false })).toThrow();
});
