import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { ComplianceCheckCandidateInput, ComplianceCheckCandidateOutput } from "@repo/contracts/compliance-check-candidate";

const require = createRequire(import.meta.url);
const script = "../../../../skills/work-compliance-check-candidate/compliance-check/scripts/check.cjs";
const { check } = require(script) as { check: (input: unknown) => unknown };
const source = (versionId: string) => ({ versionId, sha256: "a".repeat(64) });
const flagRule = { ruleId: "rule-f", metricId: "review", kind: "flag", expected: false };
const cap = { ruleId: "rule-n", metricId: "interval", kind: "limit", threshold: 0, unit: "calendar-days", operator: "at-most" };
const observation = (metricId: string, anchor: string, value: unknown) => ({ metricId, anchor, value, source: source(anchor) });
const explicitFalse = observation("review", "L1", { kind: "flag", value: false });
const exactZero = observation("interval", "L2", { kind: "number", value: 0, unit: "calendar-days" });
const checklist = { source: source("checklist-v1"), jurisdiction: "US", rules: [flagRule, cap] };
const evidence = { source: source("index-v1"), observations: [explicitFalse, exactZero] };
const fixture = { syntheticOnly: true, intent: "check-supplied-evidence-rules", scope: { projectId: "synthetic", jurisdiction: "US" }, checklist, evidence };
const run = (changes = {}) => ComplianceCheckCandidateOutput.parse(check(ComplianceCheckCandidateInput.parse({ ...fixture, ...changes })));

it("uses the exact installed package bytes", () => {
  const { skills: [skill] } = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-compliance-check/0.1.0.json", import.meta.url), "utf8"));
  expect(skill.semanticVersion).toBe("0.1.0");
  const code = skill.files.find(({ path }: { path: string }) => path === "scripts/check.cjs");
  expect(Buffer.from(code.contentBase64, "base64")).toEqual(readFileSync(require.resolve(script)));
});

it("keeps explicit false and zero as evidence while waiting for human review", () => {
  expect(run()).toMatchObject({
    summary: "pending-human-review", sourceRefs: { checklist: checklist.source, evidence: evidence.source },
    matrix: [{ status: "matches-checklist", findings: [explicitFalse] }, { status: "matches-checklist", findings: [exactZero] }],
    validation: { allRulesObserved: true }, humanDecisionRequired: true,
  });
});

it("distinguishes missing data, unknown declarations, and observations in another unit", () => {
  const missing = run({ evidence: { ...evidence, observations: [] } });
  expect(missing.matrix.map(row => row.status)).toEqual(["missing", "missing"]);
  const unknown = observation("review", "L3", { kind: "unknown" });
  const wrongUnit = observation("interval", "L4", { kind: "number", value: 0, unit: "count" });
  const rejected = run({ evidence: { ...evidence, observations: [unknown, wrongUnit] } });
  expect(rejected.matrix.map(row => row.status)).toEqual(["unknown", "incomparable"]);
  expect(rejected.unknownRuleIds).toEqual(["rule-f", "rule-n"]);
});

it("does not choose among conflicting observations and flags actual deviations", () => {
  const trueFlag = observation("review", "L5", { kind: "flag", value: true });
  const aboveLimit = observation("interval", "L6", { kind: "number", value: 1, unit: "calendar-days" });
  expect(run({ evidence: { ...evidence, observations: [explicitFalse, trueFlag, aboveLimit] } })).toMatchObject({
    matrix: [{ status: "conflicting", findings: [explicitFalse, trueFlag] }, { status: "deviation", findings: [aboveLimit] }],
    riskFlags: ["unresolved-rules", "observed-deviation"],
  });
  const floor = { ...cap, operator: "at-least" };
  expect(run({ checklist: { ...checklist, rules: [floor] }, evidence: { ...evidence, observations: [aboveLimit] } }).matrix[0])
    .toMatchObject({ status: "matches-checklist" });
});

it("blocks the wrong overlay without disclosing evidence and refuses duplicate rules", () => {
  const blocked = run({ scope: { ...fixture.scope, jurisdiction: "CN" } });
  expect(blocked).toMatchObject({ summary: "blocked-overlay", riskFlags: ["overlay-mismatch"] });
  expect(blocked.matrix.every(row => row.status === "blocked-overlay" && row.findings.length === 0)).toBe(true);
  expect(() => run({ checklist: { ...checklist, rules: [flagRule, flagRule] } })).toThrow("S112_DUPLICATE_RULE");
});
