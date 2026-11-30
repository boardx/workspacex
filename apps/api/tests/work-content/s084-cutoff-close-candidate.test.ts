import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { CutoffMonthEndCloseInput, CutoffMonthEndCloseOutput } from "@repo/contracts/month-end-close-candidate";

const require = createRequire(import.meta.url);
const path = "../../../../skills/work-month-end-close-cutoff-candidate/month-end-close/scripts/prepare.cjs";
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
const run = (cutoff: unknown, bank: unknown = bankEvidence) => CutoffMonthEndCloseOutput.parse(prepare(CutoffMonthEndCloseInput.parse({
  projectId, period, financeEvidence, bankEvidence: bank, cutoffEvidence: cutoff,
})));

it("executes the exact 0.4.0 package", () => {
  const { skills: [skill] } = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-month-end-close/0.4.0.json", import.meta.url), "utf8"));
  expect(skill.semanticVersion).toBe("0.4.0");
  expect(Buffer.from(skill.files.find(({ path }: { path: string }) => path === "scripts/prepare.cjs").contentBase64, "base64"))
    .toEqual(readFileSync(require.resolve(path)));
});

it("updates bank and cutoff independently but retains the overall human hold", () => {
  const result = run(cutoffEvidence);
  expect(result).toMatchObject({ cutoffEvidence, bankEvidence, validation: "needs-evidence-or-resolution", requiresHumanDecision: true });
  expect(result.checks.map(row => row.state)).toEqual(["evidence-ready", "missing", "evidence-ready", "missing"]);
  expect(run(null).checks.map(row => row.state)).toEqual(["evidence-ready", "missing", "missing", "missing"]);
  expect(run(cutoffEvidence, null).checks.map(row => row.state)).toEqual(["missing", "missing", "evidence-ready", "missing"]);
});

it("retains exact adverse findings and refuses forged or foreign cutoff summaries", () => {
  const late = { ...cutoffEvidence.findings[0], postingPeriod: "2026-11", status: "cutoff-difference" };
  expect(run({ ...cutoffEvidence, findings: [late], observedExceptionCount: 1, state: "open-exceptions" }).checks[2])
    .toMatchObject({ state: "open-exceptions", currentEvidenceIds: ["entries-v1"] });
  expect(() => run({ ...cutoffEvidence, findings: [late] })).toThrow("S084_CUTOFF_INCONSISTENT");
  expect(() => run({ ...cutoffEvidence, findings: [{ ...late, status: "aligned" }] })).toThrow("S084_CUTOFF_INCONSISTENT");
  expect(() => run({ ...cutoffEvidence, projectId: "unrelated" })).toThrow("S084_CUTOFF_SCOPE_MISMATCH");
});
