import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { AiImpactAssessmentCandidateInput, AiImpactAssessmentCandidateOutput } from "@repo/contracts/ai-impact-assessment-candidate";

const require = createRequire(import.meta.url);
const script = "../../../../skills/work-ai-impact-assessment-candidate/ai-impact-assessment/scripts/assess.cjs";
const { assess } = require(script) as { assess: (input: unknown) => unknown };
const source = (versionId: string) => ({ versionId, sha256: "a".repeat(64) });
const traits = { automatedDecision: true, affectsPeople: true, usesPersonalData: null };
const observations = [{ check: "human-review", finding: "documented", anchor: "review-evidence" }, { check: "appeal-path", finding: "gap", anchor: "appeal-gap" }];
const rules = [
  { check: "human-review", when: ["automatedDecision", "affectsPeople"], anchor: "rule-review" },
  { check: "appeal-path", when: ["affectsPeople"], anchor: "rule-appeal" },
  { check: "decision-monitoring", when: ["automatedDecision"], anchor: "rule-monitoring" },
  { check: "data-review", when: ["usesPersonalData"], anchor: "rule-data" },
];
const inventory = { systemId: "demo-ai-system", source: source("inventory-v1"), traits, observations };
const checklist = { source: source("checklist-v1"), jurisdiction: "US", rules };
const scope = { projectId: "demo", systemId: inventory.systemId, jurisdiction: "US" };
const sample = { syntheticOnly: true, intent: "review-ai-impact-evidence", scope, inventory, checklist };
const run = (changes = {}) => AiImpactAssessmentCandidateOutput.parse(assess(AiImpactAssessmentCandidateInput.parse({ ...sample, ...changes })));

it("packages the exact executable used in review", () => {
  const { skills: [skill] } = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-ai-impact-assessment/0.1.0.json", import.meta.url), "utf8"));
  expect(skill.semanticVersion).toBe("0.1.0");
  const file = skill.files.find(({ path }: { path: string }) => path === "scripts/assess.cjs");
  expect(Buffer.from(file.contentBase64, "base64")).toEqual(readFileSync(require.resolve(script)));
});

it("distinguishes documented controls, observed gaps, missing evidence, and missing applicability", () => {
  expect(run()).toMatchObject({
    summary: "pending-human-review", humanDecisionRequired: true,
    matrix: [
      { status: "documented-control", ruleAnchor: "rule-review", evidenceAnchors: ["review-evidence"] },
      { status: "documented-gap", ruleAnchor: "rule-appeal", evidenceAnchors: ["appeal-gap"] },
      { status: "evidence-missing", evidenceAnchors: [] },
      { status: "applicability-unknown", evidenceAnchors: [] },
    ],
    unknowns: ["decision-monitoring", "data-review"], riskFlags: ["appeal-path"],
  });
});

it("keeps a false condition out of supplied scope and a conflict unresolved", () => {
  expect(run({ inventory: { ...inventory, traits: { ...traits, automatedDecision: false }, observations: [
    ...observations, { check: "appeal-path", finding: "documented", anchor: "appeal-other" },
  ] } })).toMatchObject({
    matrix: [
      { status: "out-of-supplied-scope", evidenceAnchors: [] },
      { status: "conflicting-evidence", evidenceAnchors: ["appeal-gap", "appeal-other"] },
      { status: "out-of-supplied-scope", evidenceAnchors: [] },
      { status: "applicability-unknown" },
    ],
    validation: { allApplicableChecksEvaluable: false },
  });
});

it("withholds findings for a mismatched overlay and rejects ambiguous or other-system evidence", () => {
  expect(run({ scope: { ...scope, jurisdiction: "CN" } })).toMatchObject({
    summary: "blocked-overlay", matrix: [], riskFlags: [], recommendedActions: ["select-matching-checklist"],
  });
  expect(() => run({ inventory: { ...inventory, systemId: "other" } })).toThrow("S125_SYSTEM_MISMATCH");
  expect(() => run({ checklist: { ...checklist, rules: [rules[0], rules[0]] } })).toThrow("S125_DUPLICATE_CHECK");
  expect(() => run({ inventory: { ...inventory, observations: [observations[0], observations[0]] } })).toThrow("S125_DUPLICATE_OBSERVATION_ANCHOR");
  expect(() => run({ syntheticOnly: false })).toThrow();
});
