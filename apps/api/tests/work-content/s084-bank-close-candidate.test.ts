import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { BankMonthEndCloseInput, BankMonthEndCloseOutput, MonthEndBankEvidence } from "@repo/contracts/month-end-close-candidate";

const require = createRequire(import.meta.url);
const path = "../../../../skills/work-month-end-close-bank-candidate/month-end-close/scripts/prepare.cjs";
const { prepare } = require(path) as { prepare: (input: unknown) => unknown };
const part = (artifactId: string) => ({ artifactId, versionId: `${artifactId}-v1`, sha256: "a".repeat(64) });
const projectId = "synthetic";
const period = "2026-10";
const bank = MonthEndBankEvidence.parse({
  projectId, period, check: "bank-reconciliation", accountId: "ac", currency: "USD", state: "evidence-ready", deltaMinor: "0",
  sourceRefs: { bank: { ...part("bank"), anchor: "bank-L1" }, ledger: { ...part("cash"), anchor: "ledger-L1" } },
  requiresHumanDecision: true,
});
const financeEvidence = {
  receipt: { trialRunId: "trial", versionId: "finance-v1", sha256: "b".repeat(64) }, reconciliationStatus: "pass",
  exceptionCount: 0, underlyingSources: { pbc: part("pbc"), ledger: part("ledger") },
};
const run = (bankEvidence: unknown) => BankMonthEndCloseOutput.parse(prepare(BankMonthEndCloseInput.parse({
  projectId, period, financeEvidence, bankEvidence,
})));

it("executes the opt-in exact 0.3.0 package", () => {
  const { skills: [skill] } = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-month-end-close/0.3.0.json", import.meta.url), "utf8"));
  expect(skill.semanticVersion).toBe("0.3.0");
  expect(Buffer.from(skill.files.find(({ path }: { path: string }) => path === "scripts/prepare.cjs").contentBase64, "base64"))
    .toEqual(readFileSync(require.resolve(path)));
});

it("updates the bank row only and preserves both exact source anchors without resolving the checklist", () => {
  expect(run(bank)).toMatchObject({
    financeEvidence, bankEvidence: bank, validation: "needs-evidence-or-resolution", requiresHumanDecision: true,
    checks: [
      { check: "bank-reconciliation", state: "evidence-ready", currentEvidenceIds: ["bank-v1", "cash-v1"] },
      { check: "subledger-tie-out", state: "missing" }, { check: "cutoff-review", state: "missing" }, { check: "journal-review", state: "missing" },
    ],
  });
});

it("keeps open, unknown and absent evidence independent of passing PBC reconciliation", () => {
  expect(run({ ...bank, state: "open-exceptions", deltaMinor: "1" }).checks[0]).toMatchObject({
    state: "open-exceptions", openExceptionCount: null,
  });
  expect(run({ ...bank, state: "unknown", deltaMinor: null }).checks[0]).toMatchObject({ state: "unknown" });
  expect(run(null).checks.every(row => row.state === "missing")).toBe(true);
});

it("rejects wrong scope, repeated sources and a purported clean nonzero delta", () => {
  expect(() => run({ ...bank, period: "2026-09" })).toThrow("S084_BANK_EVIDENCE_SCOPE_MISMATCH");
  expect(() => run({ ...bank, sourceRefs: { bank: bank.sourceRefs.bank, ledger: bank.sourceRefs.bank } })).toThrow("S084_BANK_EVIDENCE_SCOPE_MISMATCH");
  expect(() => run({ ...bank, deltaMinor: "1" })).toThrow("S084_BANK_EVIDENCE_INCONSISTENT");
});
