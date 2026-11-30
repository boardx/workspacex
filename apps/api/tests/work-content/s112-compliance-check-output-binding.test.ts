import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { ComplianceCheckCandidateInput, ComplianceCheckCandidateOutput } from "@repo/contracts/compliance-check-candidate";
import { matchesComplianceCheckDraft } from "../../src/application/skill/prepare-compliance-check-trial";

const require = createRequire(import.meta.url);
const { check } = require("../../../../skills/work-compliance-check-candidate/compliance-check/scripts/check.cjs") as { check: (input: unknown) => unknown };
const source = (versionId: string) => ({ versionId, sha256: "b".repeat(64) });
const input = ComplianceCheckCandidateInput.parse({
  syntheticOnly: true, intent: "check-supplied-evidence-rules", scope: { projectId: "synthetic", jurisdiction: "US" },
  checklist: { source: source("checklist"), jurisdiction: "US", rules: [
    { ruleId: "r1", metricId: "m1", kind: "flag", expected: false },
    { ruleId: "r2", metricId: "m2", kind: "limit", operator: "at-most", threshold: 0, unit: "calendar-days" },
  ] },
  evidence: { source: source("index"), observations: [
    { metricId: "m1", value: { kind: "flag", value: false }, source: source("a"), anchor: "L1" },
    { metricId: "m2", value: { kind: "number", value: 1, unit: "calendar-days" }, source: source("b"), anchor: "L2" },
  ] },
});
const output = ComplianceCheckCandidateOutput.parse(check(input));
const artifact = (data: unknown) => {
  const bytes = Buffer.from(JSON.stringify(data));
  return { name: "compliance-check-draft.json", sizeBytes: bytes.length, contentBase64: bytes.toString("base64") };
};

it("accepts exact method output and recomputes each deterministic rule decision", () => {
  expect(matchesComplianceCheckDraft(input, [artifact(output)])).toBe(true);
  const edited = structuredClone(output);
  edited.matrix[1]!.status = "matches-checklist";
  edited.recommendedActions = [];
  edited.riskFlags = [];
  expect(ComplianceCheckCandidateOutput.safeParse(edited).success).toBe(true);
  expect(matchesComplianceCheckDraft(input, [artifact(edited)])).toBe(false);
});

it("rejects foreign evidence references or modified findings of the correct type", () => {
  const changedRef = { ...output, sourceRefs: { ...output.sourceRefs, checklist: source("different") } };
  expect(matchesComplianceCheckDraft(input, [artifact(changedRef)])).toBe(false);
  const changedFinding = structuredClone(output);
  changedFinding.matrix[0]!.findings[0]!.anchor = "other";
  expect(matchesComplianceCheckDraft(input, [artifact(changedFinding)])).toBe(false);
});

it("requires exact output filename, one artifact and content size", () => {
  const good = artifact(output);
  expect(matchesComplianceCheckDraft(input, [{ ...good, name: "accepted.json" }])).toBe(false);
  expect(matchesComplianceCheckDraft(input, [{ ...good, sizeBytes: good.sizeBytes + 1 }])).toBe(false);
  expect(matchesComplianceCheckDraft(input, [good, good])).toBe(false);
});

it("accepts the expected no-disclosure result on overlay mismatch only", () => {
  const mismatch = { ...input, scope: { ...input.scope, jurisdiction: "CN" as const } };
  expect(matchesComplianceCheckDraft(mismatch, [artifact(check(mismatch))])).toBe(true);
  expect(matchesComplianceCheckDraft(mismatch, [artifact(output)])).toBe(false);
});
