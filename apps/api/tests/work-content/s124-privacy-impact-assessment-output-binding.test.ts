import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { PrivacyImpactAssessmentCandidateInput, PrivacyImpactAssessmentCandidateOutput } from "@repo/contracts/privacy-impact-assessment-candidate";
import { matchesPrivacyImpactAssessmentDraft } from "../../src/application/skill/prepare-privacy-impact-assessment-trial";

const require = createRequire(import.meta.url);
const { compare } = require("../../../../skills/work-privacy-impact-assessment-candidate/privacy-impact-assessment/scripts/compare.cjs") as { compare: (input: unknown) => unknown };
const source = (versionId: string) => ({ versionId, sha256: "a".repeat(64) });
const input = PrivacyImpactAssessmentCandidateInput.parse({
  syntheticOnly: true, intent: "check-purpose-to-field-scope",
  scope: { projectId: "synthetic", jurisdiction: "US", assessmentId: "a" },
  inventory: { source: source("inventory"), assessmentId: "a", fields: [
    { entryId: "field-a", fieldRef: "symbolic", category: "metric", purposeId: "p", necessity: "unverified", anchor: "L1" },
    { entryId: "field-b", fieldRef: "other-symbolic", category: "other", purposeId: "p", necessity: "required", anchor: "L2" },
  ] },
  checklist: { source: source("checklist"), jurisdiction: "US", purposes: [
    { purposeId: "p", permittedCategories: ["metric"], allowOptional: false, anchor: "policy" },
  ] },
});
const output = PrivacyImpactAssessmentCandidateOutput.parse(compare(input));
const artifact = (data: unknown) => {
  const bytes = Buffer.from(JSON.stringify(data));
  return { name: "privacy-impact-draft.json", sizeBytes: bytes.length, contentBase64: bytes.toString("base64") };
};

it("accepts the exact method results and rejects promotion of an unverified field", () => {
  expect(matchesPrivacyImpactAssessmentDraft(input, [artifact(output)])).toBe(true);
  const forged = structuredClone(output);
  forged.matrix[0]!.status = "within-supplied-scope";
  forged.unknownFieldIds = [];
  forged.validation.allFieldsEvaluable = true;
  forged.recommendedActions = ["review-fields-outside-scope"];
  expect(PrivacyImpactAssessmentCandidateOutput.safeParse(forged).success).toBe(true);
  expect(matchesPrivacyImpactAssessmentDraft(input, [artifact(forged)])).toBe(false);
});

it("rejects schema-valid changed source, purpose anchor, or symbolic inventory row", () => {
  const edited = structuredClone(output);
  edited.matrix[0]!.purposeAnchor = "other";
  expect(matchesPrivacyImpactAssessmentDraft(input, [artifact(edited)])).toBe(false);
  edited.matrix[0]!.purposeAnchor = output.matrix[0]!.purposeAnchor;
  edited.matrix[0]!.field.fieldRef = "another";
  expect(matchesPrivacyImpactAssessmentDraft(input, [artifact(edited)])).toBe(false);
  expect(matchesPrivacyImpactAssessmentDraft(input, [artifact({ ...output, evidence: { ...output.evidence, checklist: source("other") } })]))
    .toBe(false);
});

it("requires one exact named draft and matching bytes", () => {
  const good = artifact(output);
  expect(matchesPrivacyImpactAssessmentDraft(input, [{ ...good, name: "privacy-approved.json" }])).toBe(false);
  expect(matchesPrivacyImpactAssessmentDraft(input, [{ ...good, sizeBytes: good.sizeBytes + 1 }])).toBe(false);
  expect(matchesPrivacyImpactAssessmentDraft(input, [good, good])).toBe(false);
});

it("accepts only the correctly withheld result under a jurisdiction mismatch", () => {
  const mismatch = { ...input, scope: { ...input.scope, jurisdiction: "CN" as const } };
  expect(matchesPrivacyImpactAssessmentDraft(mismatch, [artifact(compare(mismatch))])).toBe(true);
  expect(matchesPrivacyImpactAssessmentDraft(mismatch, [artifact(output)])).toBe(false);
});
