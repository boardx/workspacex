import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { RecruitingPipelineCandidateInput, RecruitingPipelineCandidateOutput } from "@repo/contracts/recruiting-pipeline-candidate";
import { matchesRecruitingPipelineDraft } from "../../src/application/skill/prepare-recruiting-pipeline-trial";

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

const file = (data: unknown) => {
  const bytes = Buffer.from(JSON.stringify(data));
  return { name: "recruiting-pipeline-draft.json", sizeBytes: bytes.length, contentBase64: bytes.toString("base64") };
};
const boundInput = RecruitingPipelineCandidateInput.parse({
  syntheticOnly: true, intent: "inspect-aggregate-pipeline", scope, snapshot, policy,
});

it("accepts exact candidate results and a matching jurisdiction hold", () => {
  expect(matchesRecruitingPipelineDraft(boundInput, [file(run())])).toBe(true);
  const foreign = { ...boundInput, scope: { ...boundInput.scope, jurisdiction: "CN" as const } };
  expect(matchesRecruitingPipelineDraft(foreign, [file(inspect(foreign))])).toBe(true);
  expect(matchesRecruitingPipelineDraft(foreign, [file({ ...RecruitingPipelineCandidateOutput.parse(inspect(foreign)), unknowns: ["offer"] })])).toBe(false);
});

it("rejects plausible but fabricated counts, timing, source anchors and output identities", () => {
  const output = run();
  const [intake, ...rest] = output.stages;
  if (!intake) throw new Error("missing intake row");
  for (const row of [{ ...intake, closingBacklog: 7 }, { ...intake, observedMedianDays: 0 }, { ...intake, snapshotAnchor: "other" }]) {
    const forged = RecruitingPipelineCandidateOutput.parse({ ...output, stages: [row, ...rest] });
    expect(matchesRecruitingPipelineDraft(boundInput, [file(forged)])).toBe(false);
  }
  expect(matchesRecruitingPipelineDraft(boundInput, [{ ...file(output), name: "other.json" }])).toBe(false);
  expect(matchesRecruitingPipelineDraft(boundInput, [file({ ...output, evidence: { ...output.evidence, policy: source("other") } })])).toBe(false);
});
