import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { BoundModelAuditInput, BoundModelAuditOutput } from "@repo/contracts/audit-checks-candidate";
import { matchesAuditModelSums } from "../../src/application/skill/verify-audit-model-sums";

const require = createRequire(import.meta.url);
const { check } = require("../../../../skills/work-audit-checks-source-candidate/model-audit/scripts/check.cjs") as { check: (input: unknown) => unknown };
const input = BoundModelAuditInput.parse({
  syntheticOnly: true,
  sources: { projectId: "synthetic", model: { artifactId: "model", versionId: "v1", sha256: "a".repeat(64) } },
  inputs: [
    { cellId: "A", value: 4, evidenceRef: "a-anchor" },
    { cellId: "B", value: -4, evidenceRef: "b-anchor" },
    { cellId: "C", value: null, evidenceRef: "c-anchor" },
  ],
  checks: [
    { cellId: "D", terms: ["A", "B"], reported: 0, evidenceRef: "d-formula" },
    { cellId: "E", terms: ["A", "A"], reported: 5, evidenceRef: "e-formula" },
    { cellId: "F", terms: ["C", "X", "A"], reported: 0, evidenceRef: "f-formula" },
  ],
});
const result = BoundModelAuditOutput.parse(check(input));

it("recalculates signed, repeated and missing terms and keeps exact anchors", () => {
  expect(result.checks).toMatchObject([
    { expected: 0, status: "match" },
    { expected: 8, status: "formula-mismatch", inputEvidence: ["a-anchor", "a-anchor"] },
    { expected: null, status: "unknown", unknownTerms: ["C", "X"], inputEvidence: ["c-anchor", "a-anchor"] },
  ]);
  expect(matchesAuditModelSums(input, result)).toBe(true);
});

it("rejects shape-valid favorable findings, shifted evidence anchors and omitted checks", () => {
  const [matching, mismatch, unknown] = result.checks;
  const changes = [
    [matching, { ...mismatch, expected: 5, status: "match" }, unknown],
    [matching, mismatch, { ...unknown, unknownTerms: ["X"], inputEvidence: ["a-anchor"] }],
    [matching, mismatch],
  ];
  for (const checks of changes) {
    expect(matchesAuditModelSums(input, BoundModelAuditOutput.parse({ ...result, checks }))).toBe(false);
  }
});

it("fails closed on duplicate cell declarations and nested terms", () => {
  expect(matchesAuditModelSums({ ...input, inputs: [...input.inputs, input.inputs[0]!] }, result)).toBe(false);
  const checks = [{ ...input.checks[0]!, terms: ["E"] }, ...input.checks.slice(1)];
  expect(matchesAuditModelSums({ ...input, checks }, result)).toBe(false);
});
