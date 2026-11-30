import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { RecruitingPipelineCandidateInput, RecruitingPipelineCandidateOutput } from "@repo/contracts/recruiting-pipeline-candidate";

const require = createRequire(import.meta.url);
const script = "../../../../skills/work-recruiting-pipeline-candidate/recruiting-pipeline/scripts/inspect.cjs";
const { inspect } = require(script) as { inspect: (input: unknown) => unknown };
const source = (versionId: string) => ({ versionId, sha256: "a".repeat(64) });
const scope = { projectId: "demo", periodId: "sample-window", jurisdiction: "US" };
const stage = (stage: string, additional = {}) => ({
  stage, opened: 5, entered: 3, exited: 6, closed: 2, medianCompletedDays: 4, anchor: `${stage}-row`, ...additional,
});
const snapshot = { source: source("snap-v1"), periodId: scope.periodId, stages: [stage("intake"), stage("interview")] };
const policy = { source: source("policy-v1"), jurisdiction: "US", targets: [
  { stage: "intake", maxMedianCompletedDays: 4, anchor: "intake-target" },
  { stage: "interview", maxMedianCompletedDays: 2, anchor: "interview-target" },
  { stage: "offer", maxMedianCompletedDays: 2, anchor: "offer-target" },
] };
const run = (extra = {}) => RecruitingPipelineCandidateOutput.parse(inspect(RecruitingPipelineCandidateInput.parse({
  syntheticOnly: true, intent: "inspect-aggregate-pipeline", scope, snapshot, policy, ...extra,
})));

it("runs the exact packaged operation", () => {
  const { skills: [skill] } = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-recruiting-pipeline/0.1.0.json", import.meta.url), "utf8"));
  expect(skill.semanticVersion).toBe("0.1.0");
  expect(Buffer.from(skill.files.find(({ path }: { path: string }) => path === "scripts/inspect.cjs").contentBase64, "base64")).toEqual(readFileSync(require.resolve(script)));
});

it("compares only reconciled stage metrics with the matching operational target", () => {
  expect(run()).toMatchObject({
    summary: "pending-operations-review", humanDecisionRequired: true,
    stages: [
      { status: "within-supplied-target", observedMedianDays: 4, closingBacklog: 2 },
      { status: "above-supplied-target", snapshotAnchor: "interview-row", policyAnchor: "interview-target" },
      { status: "missing-stage", observedMedianDays: null, closingBacklog: null },
    ],
    unknowns: ["offer"], riskFlags: ["interview"],
  });
});

it("does not treat missing timing as zero or accept unbalanced counts", () => {
  expect(run({ snapshot: { ...snapshot, stages: [
    stage("intake", { exited: 0, closed: 8, medianCompletedDays: 0 }),
    stage("interview", { closed: 3 }),
    stage("offer", { medianCompletedDays: null }),
  ] } })).toMatchObject({
    stages: [
      { status: "timing-unknown", observedMedianDays: null, closingBacklog: 8 },
      { status: "unbalanced-counts", observedMedianDays: null, closingBacklog: null },
      { status: "timing-unknown", observedMedianDays: null },
    ],
    unknowns: ["intake", "interview", "offer"],
  });
});

it("fails closed on foreign context, ambiguous totals, or individual fields", () => {
  expect(run({ scope: { ...scope, jurisdiction: "CN" } })).toMatchObject({
    summary: "blocked-overlay", stages: [], riskFlags: [],
  });
  expect(() => run({ scope: { ...scope, periodId: "other" } })).toThrow("S131_PERIOD_MISMATCH");
  expect(() => run({ snapshot: { ...snapshot, stages: [stage("intake"), stage("intake")] } })).toThrow("S131_DUPLICATE_STAGE");
  expect(() => run({ snapshot: { ...snapshot, stages: [stage("intake", { applicantNames: ["example"] })] } })).toThrow();
});
