import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { JournalMonthEndCloseInput, JournalMonthEndCloseOutput } from "@repo/contracts/month-end-close-candidate";

const require = createRequire(import.meta.url);
const path = "../../../../skills/work-month-end-close-journal-candidate/month-end-close/scripts/prepare.cjs";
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
const journalEvidence = {
  projectId, period, check: "journal-review", state: "evidence-ready", observedExceptions: 0, source: source("journal"),
  findings: [{ entryId: "j1", status: "no-issue-recorded", journalAnchor: "J1", reviewAnchor: "R1" }],
  requiresHumanDecision: true,
};
const run = (journal: unknown, finance = financeEvidence) => JournalMonthEndCloseOutput.parse(prepare(JournalMonthEndCloseInput.parse({
  projectId, period, financeEvidence: finance, bankEvidence, cutoffEvidence, subledgerEvidence, journalEvidence: journal,
})));

it("executes the exact 0.6.0 package", () => {
  const { skills: [skill] } = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-month-end-close/0.6.0.json", import.meta.url), "utf8"));
  expect(skill.semanticVersion).toBe("0.6.0");
  expect(Buffer.from(skill.files.find(({ path }: { path: string }) => path === "scripts/prepare.cjs").contentBase64, "base64"))
    .toEqual(readFileSync(require.resolve(path)));
});



it("preserves four independent exact evidence records and requires a human after readiness", () => {
  const output = run(journalEvidence);
  expect(output).toMatchObject({ bankEvidence, cutoffEvidence, subledgerEvidence, journalEvidence,
    validation: "ready-for-human-review", requiresHumanDecision: true, riskFlags: [],
  });
  expect(output.checks.map(row => row.state)).toEqual(Array(4).fill("evidence-ready"));
  expect(run(null).checks.map(row => row.state)).toEqual(["evidence-ready", "evidence-ready", "evidence-ready", "missing"]);
  expect(run(journalEvidence, { ...financeEvidence, reconciliationStatus: "fail", exceptionCount: 1 }).validation)
    .toBe("needs-evidence-or-resolution");
});

it("retains known issues and unverified records and rejects fabricated readiness", () => {
  const finding = journalEvidence.findings[0]!;
  const adverse = { ...finding, status: "same-person" };
  expect(run({ ...journalEvidence, findings: [adverse], state: "open-exceptions", observedExceptions: 1 }).checks[3])
    .toMatchObject({ state: "open-exceptions", currentEvidenceIds: ["journal-v1"] });
  const unverified = { ...finding, status: "review-unverified", reviewAnchor: null };
  expect(run({ ...journalEvidence, findings: [unverified], state: "unknown" }).checks[3]?.state).toBe("unknown");
  expect(() => run({ ...journalEvidence, findings: [adverse] })).toThrow("S084_JOURNAL_INCONSISTENT");
  expect(() => run({ ...journalEvidence, findings: [{ ...finding, reviewAnchor: null }] })).toThrow("S084_JOURNAL_INCONSISTENT");
  expect(() => run({ ...journalEvidence, period: "2026-09" })).toThrow("S084_JOURNAL_SCOPE_MISMATCH");
});
