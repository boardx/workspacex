import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { AiImpactAssessmentCandidateInput, AiImpactAssessmentCandidateOutput } from "@repo/contracts/ai-impact-assessment-candidate";
import { matchesAiImpactAssessmentDraft } from "../../src/application/skill/prepare-ai-impact-assessment-trial";

const require = createRequire(import.meta.url);
const { assess } = require("../../../../skills/work-ai-impact-assessment-candidate/ai-impact-assessment/scripts/assess.cjs") as { assess: (input: unknown) => unknown };
const source = (versionId: string) => ({ versionId, sha256: "a".repeat(64) });
const input = AiImpactAssessmentCandidateInput.parse({
  syntheticOnly: true, intent: "review-ai-impact-evidence",
  scope: { projectId: "synthetic", jurisdiction: "US", systemId: "system" },
  inventory: {
    source: source("inventory"), systemId: "system",
    traits: { automatedDecision: true, affectsPeople: true, usesPersonalData: null },
    observations: [
      { check: "appeal-path", finding: "gap", anchor: "gap" },
      { check: "appeal-path", finding: "documented", anchor: "control" },
    ],
  },
  checklist: { source: source("checklist"), jurisdiction: "US", rules: [
    { check: "appeal-path", anchor: "rule-appeal", when: ["affectsPeople"] },
    { check: "data-review", anchor: "rule-data", when: ["usesPersonalData"] },
  ] },
});
const output = AiImpactAssessmentCandidateOutput.parse(assess(input));
const artifact = (data: unknown) => {
  const bytes = Buffer.from(JSON.stringify(data));
  return { name: "ai-impact-draft.json", sizeBytes: bytes.length, contentBase64: bytes.toString("base64") };
};

it("accepts exact packaged output and exact mismatched-overlay hold output", () => {
  expect(matchesAiImpactAssessmentDraft(input, [artifact(output)])).toBe(true);
  const blocked = AiImpactAssessmentCandidateInput.parse({ ...input, scope: { ...input.scope, jurisdiction: "CN" } });
  expect(matchesAiImpactAssessmentDraft(blocked, [artifact(assess(blocked))])).toBe(true);
  expect(matchesAiImpactAssessmentDraft(blocked, [artifact(output)])).toBe(false);
});

it("rejects schema-valid output that conceals conflict or invents applicability", () => {
  const [appeal, data] = output.matrix;
  const optimistic = AiImpactAssessmentCandidateOutput.parse({
    ...output,
    matrix: [{ ...appeal, status: "documented-control", evidenceAnchors: ["control"] },
      { ...data, status: "out-of-supplied-scope" }],
    unknowns: [], riskFlags: [], recommendedActions: [],
    validation: { ...output.validation, allApplicableChecksEvaluable: true },
  });
  expect(matchesAiImpactAssessmentDraft(input, [artifact(optimistic)])).toBe(false);
});

it("rejects another source and inaccurate artifact names or sizes", () => {
  const file = artifact(output);
  expect(matchesAiImpactAssessmentDraft(input, [artifact({ ...output, evidence: { ...output.evidence, inventory: source("other") } })])).toBe(false);
  expect(matchesAiImpactAssessmentDraft(input, [{ ...file, name: "other.json" }])).toBe(false);
  expect(matchesAiImpactAssessmentDraft(input, [{ ...file, sizeBytes: file.sizeBytes - 1 }])).toBe(false);
  expect(matchesAiImpactAssessmentDraft(input, [file, file])).toBe(false);
});

it("refuses ambiguous duplicate input even if the output is well formed", () => {
  const inconsistent = { ...input, checklist: { ...input.checklist, rules: [...input.checklist.rules, ...input.checklist.rules] } };
  expect(matchesAiImpactAssessmentDraft(inconsistent, [artifact(output)])).toBe(false);
});
