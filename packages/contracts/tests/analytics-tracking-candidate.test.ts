import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { AnalyticsTrackingCandidateInput, AnalyticsTrackingCandidateOutput } from "../src/analytics-tracking-candidate";

const require = createRequire(import.meta.url);
const script = "../../../skills/work-analytics-tracking-candidate/analytics-tracking/scripts/verify.cjs";
const { verifyTrackingFixtures } = require(script) as { verifyTrackingFixtures: (input: unknown) => unknown };
const ref = (sourceId: string) => ({ sourceId, versionId: "v1", sha256: "a".repeat(64), anchor: "rows" });
const plan = [
  { event: "campaign-view", properties: [{ field: "channel", required: true, allowedCodes: ["email", "search"] }], minAcceptedFixtures: 1 },
  { event: "conversion", properties: [
    { field: "conversion-kind", required: true, allowedCodes: ["signup"] },
    { field: "campaign-code", required: false, allowedCodes: ["campaign-a"] },
  ], minAcceptedFixtures: 1 },
];
const view = { sampleId: "fixture-1", event: "campaign-view", properties: [{ field: "channel", value: "email" }] };
const conversion = { sampleId: "fixture-2", event: "conversion", properties: [{ field: "conversion-kind", value: "signup" }] };
const input = {
  syntheticOnly: true, scope: { projectId: "p", measurementPlanRef: "demo", intent: "review-synthetic-event-contract" },
  sources: { contract: ref("contract"), fixture: ref("sample-list") }, plan, samples: [view, conversion],
};
const run = (changes = {}) => AnalyticsTrackingCandidateOutput.parse(
  verifyTrackingFixtures(AnalyticsTrackingCandidateInput.parse({ ...input, ...changes })),
);

it("packs the exact tested offline method", () => {
  const pack = JSON.parse(readFileSync(new URL("../../../skills/starter-packs/work-analytics-tracking/0.1.0.json", import.meta.url), "utf8"));
  const method = pack.skills[0].files.find(({ path }: { path: string }) => path === "scripts/verify.cjs");
  expect(pack.skills[0].semanticVersion).toBe("0.1.0");
  expect(Buffer.from(method.contentBase64, "base64")).toEqual(readFileSync(require.resolve(script)));
});

it("checks each expected event and allows an absent optional metadata property", () => {
  expect(run()).toMatchObject({
    state: "fixture-ready-for-review", sources: input.sources, humanReviewRequired: true,
    coverage: [{ status: "covered", conformingFixtures: 1 }, { status: "covered", conformingFixtures: 1 }],
    results: [{ status: "conforms" }, { status: "conforms" }],
  });
});

it("identifies missing, unexpected and mismatched fields without exposing raw values", () => {
  const invalid = { ...conversion, properties: [{ field: "campaign-code", value: "invalid-raw-value" }, { field: "placement", value: "tile" }] };
  const result = run({ samples: [view, invalid] });
  expect(result).toMatchObject({ state: "fixture-gaps-present", results: [{}, { issues: [
    { field: "conversion-kind", kind: "required-field-missing" },
    { field: "campaign-code", kind: "code-not-allowed" },
    { field: "placement", kind: "field-outside-plan" },
  ] }], coverage: [{}, { conformingFixtures: 0, status: "insufficient-conforming-fixtures" }] });
  expect(JSON.stringify(result)).not.toContain("invalid-raw-value");
});

it("does not count extra events or unobserved expected events as coverage", () => {
  expect(run({ samples: [view, conversion, { sampleId: "fixture-3", event: "checkout-step", properties: [] }] })).toMatchObject({
    state: "fixture-gaps-present", results: [{}, {}, { status: "event-outside-plan" }],
  });
  expect(run({ samples: [] })).toMatchObject({
    state: "fixture-gaps-present", coverage: [{ conformingFixtures: 0 }, { conformingFixtures: 0 }],
  });
});

it.each([
  [{ plan: [plan[0], plan[0]] }, "S059_DUPLICATE_EVENT_OR_SAMPLE"],
  [{ samples: [view, view] }, "S059_DUPLICATE_EVENT_OR_SAMPLE"],
  [{ plan: [{ ...plan[0], properties: [{ field: "channel", required: true, allowedCodes: ["email", "email"] }] }] }, "S059_AMBIGUOUS_EVENT_CONTRACT"],
  [{ samples: [{ ...view, properties: [...view.properties, ...view.properties] }] }, "S059_DUPLICATE_SAMPLE_FIELD"],
])("rejects ambiguous fixture specifications (%j)", (changes, code) => {
  expect(() => run(changes)).toThrow(code);
});

it("rejects personal identifiers and actual tracking actions", () => {
  expect(() => run({ samples: [{ ...view, browserId: "fixture" }] })).toThrow();
  expect(() => run({ samples: [{ ...view, properties: [{ field: "email", value: "synthetic" }] }] })).toThrow();
  expect(() => run({ instrumentWebsite: true })).toThrow();
  expect(() => run({ syntheticOnly: false })).toThrow();
});
