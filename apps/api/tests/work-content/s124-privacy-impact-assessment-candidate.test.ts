import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { PrivacyImpactAssessmentCandidateInput, PrivacyImpactAssessmentCandidateOutput } from "@repo/contracts/privacy-impact-assessment-candidate";

const require = createRequire(import.meta.url);
const script = "../../../../skills/work-privacy-impact-assessment-candidate/privacy-impact-assessment/scripts/compare.cjs";
const { compare } = require(script) as { compare: (input: unknown) => unknown };
const source = (versionId: string) => ({ versionId, sha256: "a".repeat(64) });
const field = (entryId: string, changes = {}) => ({
  entryId, fieldRef: `symbolic-${entryId}`, category: "usage-count", purposeId: "operation",
  necessity: "required", anchor: `${entryId}-row`, ...changes,
});
const lookup = { purposeId: "operation", permittedCategories: ["usage-count"], allowOptional: false, anchor: "policy-row" };
const a = field("count");
const beyond = field("outside", { category: "category-other" });
const optional = field("optional", { necessity: "optional" });
const inventory = { source: source("inventory"), assessmentId: "a", fields: [a, beyond, optional] };
const checklist = { source: source("checklist"), jurisdiction: "US", purposes: [lookup] };
const fixture = { syntheticOnly: true, intent: "check-purpose-to-field-scope", scope: { projectId: "synthetic", assessmentId: "a", jurisdiction: "US" }, inventory, checklist };
const run = (changes = {}) => PrivacyImpactAssessmentCandidateOutput.parse(compare(PrivacyImpactAssessmentCandidateInput.parse({ ...fixture, ...changes })));

it("uses the exact packaged method implementation", () => {
  const { skills: [skill] } = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-privacy-impact-assessment/0.1.0.json", import.meta.url), "utf8"));
  expect(skill.semanticVersion).toBe("0.1.0");
  const code = skill.files.find(({ path }: { path: string }) => path === "scripts/compare.cjs");
  expect(Buffer.from(code.contentBase64, "base64")).toEqual(readFileSync(require.resolve(script)));
});

it("distinguishes permitted metadata, category outside scope and optional outside scope with anchors", () => {
  expect(run()).toMatchObject({
    summary: "pending-human-review", evidence: { checklist: checklist.source, inventory: inventory.source },
    matrix: [
      { field: a, status: "within-supplied-scope", purposeAnchor: lookup.anchor },
      { field: beyond, status: "outside-supplied-scope", purposeAnchor: lookup.anchor },
      { field: optional, status: "optional-outside-supplied-scope", purposeAnchor: lookup.anchor },
    ],
    recommendedActions: ["review-fields-outside-scope"], humanDecisionRequired: true,
  });
});

it("separates missing purpose, unlisted purpose and unverified necessity", () => {
  const unknown = field("unknown", { purposeId: null });
  const unlisted = field("unlisted", { purposeId: "no-such-purpose" });
  const necessity = field("necessity", { necessity: "unverified" });
  expect(run({ inventory: { ...inventory, fields: [unknown, unlisted, necessity] } })).toMatchObject({
    matrix: [{ status: "purpose-unverified", purposeAnchor: null }, { status: "unknown-purpose", purposeAnchor: null },
      { status: "necessity-unverified", purposeAnchor: lookup.anchor }],
    unknownFieldIds: ["unknown", "unlisted", "necessity"], validation: { allFieldsEvaluable: false },
  });
});

it("uses explicit checklist permission for optional fields and stays under human review", () => {
  const outcome = run({ inventory: { ...inventory, fields: [optional] }, checklist: { ...checklist, purposes: [{ ...lookup, allowOptional: true }] } });
  expect(outcome).toMatchObject({
    summary: "pending-human-review", matrix: [{ status: "within-supplied-scope" }], humanDecisionRequired: true,
  });
});

it("withholds metadata under another overlay and rejects conflicting or foreign inventory", () => {
  expect(run({ scope: { ...fixture.scope, jurisdiction: "CN" } })).toMatchObject({
    summary: "blocked-overlay", matrix: [], unknownFieldIds: [], recommendedActions: ["select-matching-checklist"],
  });
  expect(() => run({ checklist: { ...checklist, purposes: [lookup, lookup] } })).toThrow("S124_DUPLICATE_PURPOSE");
  expect(() => run({ inventory: { ...inventory, fields: [a, a] } })).toThrow("S124_DUPLICATE_FIELD_ENTRY");
  expect(() => run({ scope: { ...fixture.scope, assessmentId: "other" } })).toThrow("S124_ASSESSMENT_MISMATCH");
});
