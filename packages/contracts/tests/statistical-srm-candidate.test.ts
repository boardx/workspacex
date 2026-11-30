import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { StatisticalSrmCandidateInput, StatisticalSrmCandidateOutput } from "../src/statistical-srm-candidate";

const require = createRequire(import.meta.url);
const script = "../../../skills/work-statistical-srm-candidate/statistical-analysis/scripts/screen.cjs";
const { screenAllocation } = require(script) as { screenAllocation: (input: unknown) => unknown };
const designRef = { projectId: "p1", sourceId: "experiment-plan", versionId: "v3", sha256: "a".repeat(64), anchor: "allocation" };
const observationRef = { ...designRef, sourceId: "assignments", versionId: "v7", sha256: "b".repeat(64), anchor: "unique-units" };
const design = {
  evidence: designRef, randomizationUnit: "participant",
  arms: [
    { armId: "control", weightBasisPoints: 5000 },
    { armId: "treatment", weightBasisPoints: 5000 },
  ],
};
const observation = {
  evidence: observationRef, countingUnit: "participant",
  arms: [{ armId: "treatment", units: 19040 }, { armId: "control", units: 20960 }],
};
const input = { syntheticOnly: true, projectId: "p1", design, observation };
const run = (changes = {}) => StatisticalSrmCandidateOutput.parse(screenAllocation(StatisticalSrmCandidateInput.parse({ ...input, ...changes })));

it("ships the tested method and matches the reported code digest", () => {
  const pack = JSON.parse(readFileSync(new URL("../../../skills/starter-packs/work-statistical-srm/0.1.0.json", import.meta.url), "utf8"));
  const method = pack.skills[0].files.find(({ path }: { path: string }) => path === "scripts/screen.cjs");
  const scriptBytes = readFileSync(require.resolve(script));
  expect(pack.skills[0].semanticVersion).toBe("1.0.1");
  expect(Buffer.from(method.contentBase64, "base64")).toEqual(scriptBytes);
  expect(run().codeSha256).toBe(createHash("sha256").update(scriptBytes).digest("hex"));
});

it("detects the original 20960/19040 SRM case and emits no effect result", () => {
  const report = run();
  expect(report).toMatchObject({
    srm: {
      status: "evaluated", detected: true, chiSquare: 92.16,
      arms: [
        { armId: "control", units: 20960, expectedUnits: 20000 },
        { armId: "treatment", units: 19040, expectedUnits: 20000 },
      ],
    },
    verdict: "invalid-design", effectsAnalyzed: false, sourcesVerified: false, humanReviewRequired: true,
    designRef, observationRef,
  });
  if (report.srm.status !== "evaluated") throw new Error("Expected an allocation result");
  expect(report.srm.pValue / 7.994442411452461e-22).toBeCloseTo(1, 4);
  expect(report).not.toHaveProperty("results");
});

it("uses declared unequal allocation and leaves normal outcome analysis unrun", () => {
  expect(run({
    design: { ...design, arms: [{ armId: "control", weightBasisPoints: 8000 }, { armId: "treatment", weightBasisPoints: 2000 }] },
    observation: { ...observation, arms: [{ armId: "control", units: 80 }, { armId: "treatment", units: 20 }] },
  })).toMatchObject({
    verdict: "allocation-screen-passed", srm: { status: "evaluated", detected: false, chiSquare: 0, pValue: 1 },
    effectsAnalyzed: false,
  });
});

it.each([
  [[512, 412], false],
  [[511, 411], true],
])("decides around the fixed chi-square threshold for counts %j", (counts, detected) => {
  const report = run({ observation: {
    ...observation, arms: [{ armId: "control", units: counts[0] }, { armId: "treatment", units: counts[1] }],
  } });
  expect(report.srm).toMatchObject({ status: "evaluated", detected });
  if (report.srm.status !== "evaluated") throw new Error("Expected an allocation result");
  expect(report.srm.pValue < report.srm.threshold).toBe(detected);
});

it.each([
  [{ observation: { ...observation, countingUnit: "device" } }, "unit-mismatch"],
  [{ observation: { ...observation, arms: [{ armId: "control", units: 0 }, { armId: "treatment", units: 0 }] } }, "empty-sample"],
  [{ observation: { ...observation, arms: [{ armId: "control", units: 4 }, { armId: "treatment", units: 3 }] } }, "expected-count-too-small"],
])("does not evaluate when applicable design assumptions are missing (%j)", (input, reason) => {
  expect(run(input)).toMatchObject({ verdict: "inconclusive", srm: { status: "not-run", reason } });
});

it.each([
  [{ design: { ...design, evidence: { ...designRef, projectId: "other" } } }, "S161_SOURCE_SCOPE_MISMATCH"],
  [{ observation: { ...observation, evidence: designRef } }, "S161_SEPARATE_DESIGN_AND_OBSERVATION_REQUIRED"],
  [{ observation: { ...observation, arms: [{ armId: "unknown", units: 40 }, observation.arms[0]] } }, "S161_ARM_MISMATCH"],
  [{ design: { ...design, arms: [{ armId: "control", weightBasisPoints: 4999 }, design.arms[1]] } }, "S161_INVALID_ALLOCATION"],
])("refuses mismatched allocation evidence (%j)", (input, code) => {
  expect(() => run(input)).toThrow(code);
});

it("rejects outcome data, caller-supplied authority and non-synthetic mode", () => {
  expect(() => run({ outcomeData: [] })).toThrow();
  expect(() => run({ upstreamGate: "pass" })).toThrow();
  expect(() => run({ syntheticOnly: false })).toThrow();
});
