import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { PeopleAnalyticsCandidateInput, PeopleAnalyticsCandidateOutput } from "@repo/contracts/people-analytics-candidate";
import { matchesPeopleAnalyticsDraft } from "../../src/application/skill/prepare-people-analytics-trial";

const require = createRequire(import.meta.url);
const script = "../../../../skills/work-people-analytics-candidate/people-analytics/scripts/calculate.cjs";
const { calculate } = require(script) as { calculate: (input: unknown) => unknown };
const source = (versionId: string) => ({ versionId, sha256: "a".repeat(64) });
const scope = { projectId: "synthetic", periodId: "period", jurisdiction: "US" };
const training = { metric: "training-participation", eligible: 40, observed: 30, anchor: "aggregate-training" };
const survey = { metric: "survey-response", eligible: 9, observed: 8, anchor: "suppressed-survey" };
const snapshot = { source: source("snapshot"), periodId: scope.periodId, measures: [training, survey] };
const policy = { source: source("policy"), jurisdiction: "US", minimumCohort: 10, definitions: [
  { metric: training.metric, targetBasisPoints: 7500, anchor: "training-target" },
  { metric: survey.metric, targetBasisPoints: 5000, anchor: "survey-target" },
  { metric: "onboarding-completion", targetBasisPoints: 7000, anchor: "onboarding-target" },
] };
const run = (extra = {}) => PeopleAnalyticsCandidateOutput.parse(calculate(PeopleAnalyticsCandidateInput.parse({
  syntheticOnly: true, intent: "compare-aggregate-coverage", scope, snapshot, policy, ...extra,
})));

it("runs the exact packaged calculation", () => {
  const { skills: [skill] } = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-people-analytics/0.1.0.json", import.meta.url), "utf8"));
  expect(skill.semanticVersion).toBe("0.1.0");
  expect(Buffer.from(skill.files.find(({ path }: { path: string }) => path === "scripts/calculate.cjs").contentBase64, "base64")).toEqual(readFileSync(require.resolve(script)));
});

it("calculates the rate at the target and suppresses smaller cohorts without releasing an anchor", () => {
  expect(run()).toMatchObject({ humanDecisionRequired: true, rates: [
    { status: "at-or-above-target", rateBasisPoints: 7500, sourceAnchor: "aggregate-training" },
    { status: "suppressed-cohort", rateBasisPoints: null, sourceAnchor: null },
    { status: "missing-measure", rateBasisPoints: null, sourceAnchor: null },
  ], unknowns: ["survey-response", "onboarding-completion"], riskFlags: [] });
});

it("separates a measured zero from incomplete and inconsistent aggregate counts", () => {
  expect(run({ snapshot: { ...snapshot, measures: [
    { ...training, observed: 0 }, { ...survey, eligible: 50, observed: null },
    { metric: "onboarding-completion", eligible: 10, observed: 11, anchor: "onboarding-count" },
  ] } })).toMatchObject({ rates: [
    { status: "below-target", rateBasisPoints: 0 },
    { status: "incomplete-counts", rateBasisPoints: null },
    { status: "inconsistent-counts", rateBasisPoints: null },
  ], riskFlags: ["training-participation", "onboarding-completion"] });
});

it("uses the unrounded ratio for the threshold and withholds mismatched overlays", () => {
  expect(run({ snapshot: { ...snapshot, measures: [{ ...training, eligible: 20001, observed: 15000 }] } }).rates[0])
    .toMatchObject({ rateBasisPoints: 7500, status: "below-target" });
  expect(run({ scope: { ...scope, jurisdiction: "CN" } })).toMatchObject({ summary: "blocked-overlay", rates: [] });
});

it("refuses individual fields, low thresholds, duplicate metrics and foreign periods", () => {
  expect(() => run({ snapshot: { ...snapshot, measures: [{ ...training, employeeId: "some-person" }] } })).toThrow();
  expect(() => run({ policy: { ...policy, minimumCohort: 9 } })).toThrow();
  expect(() => run({ snapshot: { ...snapshot, measures: [training, training] } })).toThrow("S136_DUPLICATE_METRIC");
  expect(() => run({ scope: { ...scope, periodId: "other" } })).toThrow("S136_PERIOD_MISMATCH");
});

const artifact = (data: unknown) => {
  const bytes = Buffer.from(JSON.stringify(data));
  return { name: "people-analytics-draft.json", sizeBytes: bytes.length, contentBase64: bytes.toString("base64") };
};
const bound = PeopleAnalyticsCandidateInput.parse({
  syntheticOnly: true, intent: "compare-aggregate-coverage", scope, snapshot, policy,
});

it("accepts the exact result and blocks attaching observations to a mismatched overlay", () => {
  const output = run();
  expect(matchesPeopleAnalyticsDraft(bound, [artifact(output)])).toBe(true);
  const other = { ...bound, scope: { ...bound.scope, jurisdiction: "CN" as const } };
  const held = PeopleAnalyticsCandidateOutput.parse(calculate(other));
  expect(matchesPeopleAnalyticsDraft(other, [artifact(held)])).toBe(true);
  expect(matchesPeopleAnalyticsDraft(other, [artifact({ ...held, rates: output.rates })])).toBe(false);
});

it("rejects plausible fabricated progress, unsuppressed cohort anchors, and unrelated sources", () => {
  const output = run();
  const [trainingRate, surveyRate, ...rest] = output.rates;
  if (!trainingRate || !surveyRate) throw new Error("missing expected rates");
  const forgedRates = [
    [{ ...trainingRate, rateBasisPoints: 7501 }, surveyRate, ...rest],
    [trainingRate, { ...surveyRate, sourceAnchor: "suppressed-survey" }, ...rest],
  ];
  for (const rates of forgedRates) {
    expect(matchesPeopleAnalyticsDraft(bound, [artifact(PeopleAnalyticsCandidateOutput.parse({ ...output, rates }))])).toBe(false);
  }
  expect(matchesPeopleAnalyticsDraft(bound, [artifact({ ...output, evidence: { ...output.evidence, snapshot: source("other") } })])).toBe(false);
  const good = artifact(output);
  expect(matchesPeopleAnalyticsDraft(bound, [{ ...good, sizeBytes: good.sizeBytes - 1 }])).toBe(false);
  expect(matchesPeopleAnalyticsDraft(bound, [good, good])).toBe(false);
});
