import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { SubledgerMonthEndCloseInput, SubledgerMonthEndCloseOutput } from "@repo/contracts/month-end-close-candidate";

const require = createRequire(import.meta.url);
const path = "../../../../skills/work-month-end-close-subledger-candidate/month-end-close/scripts/prepare.cjs";
const { prepare } = require(path) as { prepare: (input: unknown) => unknown };
const source = (artifactId: string) => ({ artifactId, versionId: artifactId + "-v1", sha256: "a".repeat(64) });
const projectId = "synthetic";
const period = "2026-10";
const cutoffEvidence = {
  projectId, period, check: "cutoff-review", state: "evidence-ready", observedExceptionCount: 0, source: source("entries"),
  findings: [{ entryId: "signed", servicePeriod: period, postingPeriod: period, status: "aligned", anchor: "posting-L1" }],
  requiresHumanDecision: true,
};
const bankEvidence = {
  projectId, period, check: "bank-reconciliation", state: "evidence-ready", deltaMinor: "0", currency: "USD", accountId: "account",
  sourceRefs: { bank: { ...source("bank"), anchor: "bank-L1" }, ledger: { ...source("ledger"), anchor: "ledger-L1" } },
  requiresHumanDecision: true,
};
const financeEvidence = {
  receipt: { trialRunId: "trial", versionId: "finance-v1", sha256: "b".repeat(64) }, reconciliationStatus: "pass",
  exceptionCount: 0, underlyingSources: { pbc: source("pbc"), ledger: source("finance-ledger") },
};
const subledgerEvidence = {
  projectId, period, check: "subledger-tie-out", state: "evidence-ready", observedDifferences: 0, controlGroup: "control", currency: "USD",
  sourceRefs: { subledger: source("subledger"), generalLedger: source("control-ledger") },
  findings: [{ accountRef: "account", status: "matched", deltaMinor: "0", subledgerAnchor: "sub-L1", generalLedgerAnchor: "gl-L1" }],
  requiresHumanDecision: true,
};
const run = (subledger: unknown) => SubledgerMonthEndCloseOutput.parse(prepare(SubledgerMonthEndCloseInput.parse({
  projectId, period, financeEvidence, bankEvidence, cutoffEvidence, subledgerEvidence: subledger,
})));

it("executes the exact 0.5.0 package", () => {
  const { skills: [skill] } = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-month-end-close/0.5.0.json", import.meta.url), "utf8"));
  expect(skill.semanticVersion).toBe("0.5.0");
  expect(Buffer.from(skill.files.find(({ path }: { path: string }) => path === "scripts/prepare.cjs").contentBase64, "base64"))
    .toEqual(readFileSync(require.resolve(path)));
});


it("updates only the independent subledger readiness while retaining journal as missing and requiring review", () => {
  const result = run(subledgerEvidence);
  expect(result).toMatchObject({ subledgerEvidence, bankEvidence, cutoffEvidence,
    validation: "needs-evidence-or-resolution", requiresHumanDecision: true,
  });
  expect(result.checks.map(row => row.state)).toEqual(["evidence-ready", "evidence-ready", "evidence-ready", "missing"]);
  expect(result.checks[1]?.currentEvidenceIds).toEqual(["subledger-v1", "control-ledger-v1"]);
  expect(run(null).checks.map(row => row.state)).toEqual(["evidence-ready", "missing", "evidence-ready", "missing"]);
});

it("retains opposing differences and missing source rows as distinct findings", () => {
  const row = subledgerEvidence.findings[0]!;
  const findings = [
    { ...row, status: "difference", deltaMinor: "1" },
    { ...row, accountRef: "other", status: "difference", deltaMinor: "-1" },
    { ...row, accountRef: "gap", status: "missing-subledger", deltaMinor: null, subledgerAnchor: null },
  ];
  expect(run({ ...subledgerEvidence, findings, observedDifferences: 2, state: "open-exceptions" }).checks[1])
    .toMatchObject({ state: "open-exceptions", openExceptionCount: null });
  expect(run({ ...subledgerEvidence, findings: [findings[2]], observedDifferences: 0, state: "unknown" }).checks[1])
    .toMatchObject({ state: "unknown", openExceptionCount: null });
  expect(() => run({ ...subledgerEvidence, findings })).toThrow("S084_SUBLEDGER_INCONSISTENT");
});

it("rejects account findings with fabricated deltas, duplicate rows or foreign period", () => {
  const row = subledgerEvidence.findings[0]!;
  expect(() => run({ ...subledgerEvidence, findings: [{ ...row, subledgerAnchor: null }] })).toThrow("S084_SUBLEDGER_INCONSISTENT");
  expect(() => run({ ...subledgerEvidence, findings: [row, row] })).toThrow("S084_SUBLEDGER_SCOPE_MISMATCH");
  expect(() => run({ ...subledgerEvidence, period: "2026-09" })).toThrow("S084_SUBLEDGER_SCOPE_MISMATCH");
});
