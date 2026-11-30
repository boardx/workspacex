import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { AuditEvidenceWithFinanceInput, AuditEvidenceWithFinanceOutput } from "@repo/contracts/audit-evidence-candidate";
import { matchesAuditEvidenceTrialOutput } from "../../src/application/skill/prepare-audit-evidence-trial";

const receipt = JSON.parse(readFileSync(new URL("../../../../docs/testing/work-stack-effects-2026-10-01/cloud-20261130/round107-w038/runtime-receipt.json", import.meta.url), "utf8"));
const output = AuditEvidenceWithFinanceOutput.parse(receipt.output);
const input = AuditEvidenceWithFinanceInput.strip().parse(output);
const artifact = (value: unknown) => {
  const bytes = Buffer.from(JSON.stringify(value));
  return { name: "audit-evidence-draft.json", contentBase64: bytes.toString("base64"), sizeBytes: bytes.length };
};

it("validates the exact persisted draft and rejects a shape-valid change to a source finding", () => {
  expect(matchesAuditEvidenceTrialOutput("v3", input, [artifact(output)])).toBe(true);
  const changed = structuredClone(output);
  changed.reconciliationDraft.rows[0]!.deltaMinorUnits = 0;
  expect(AuditEvidenceWithFinanceOutput.safeParse(changed).success).toBe(true);
  expect(matchesAuditEvidenceTrialOutput("v3", input, [artifact(changed)])).toBe(false);
});

it("rejects invalid output state, version profile, filename, extra artifacts and size", () => {
  const pdf = { ...artifact(output), name: "audit-opinion.pdf" };
  expect(matchesAuditEvidenceTrialOutput("v3", input, [artifact({ ...output, financeGate: "pass" })])).toBe(false);
  expect(matchesAuditEvidenceTrialOutput("v2", input, [artifact(output)])).toBe(false);
  expect(matchesAuditEvidenceTrialOutput("v3", input, [pdf])).toBe(false);
  expect(matchesAuditEvidenceTrialOutput("v3", input, [artifact(output), pdf])).toBe(false);
  expect(matchesAuditEvidenceTrialOutput("v3", input, [{ ...artifact(output), sizeBytes: 1 }])).toBe(false);
});
