import { resolve } from "node:path";
import { expect, it } from "vitest";
import { judgeWorkStackGates } from "../../src/application/work-eval/work-stack-gates";
import { collectGateSubjects } from "../../src/infrastructure/work-eval/fs-work-stack-gates";

const root = resolve(import.meta.dirname, "../../../..");
const reportFile = "S003-20261001T071444-f3e91b.json";
function enterpriseSearch() {
  const subject = collectGateSubjects(root).find(candidate => candidate.stableId === "S003" &&
    candidate.versionDigest === "sha256:7b5be5eda90cc8e90e484d57166604dd406e43a06ed570510a2b06cc36bbd7bd");
  const exact = subject?.reports.find(row => row.path.endsWith(reportFile));
  if (!subject || !exact) throw new Error("historical S003 1.0.1 evidence is unavailable");
  return { subject, exact };
}

it("retains an authentic exact tuple when a newer report is for different evaluation bytes", () => {
  const { subject, exact } = enterpriseSearch();
  expect(judgeWorkStackGates({ ...subject, reports: [exact] }).gates.find(gate => gate.gate === "G4"))
    .toMatchObject({ outcome: "pass", reason: expect.stringContaining(reportFile) });
  const differentSuite = {
    path: "newer-different-suite.json",
    report: {
      ...exact.report, finishedAt: "2026-10-10T00:00:00.000Z", suiteDigest: "sha256:" + "a".repeat(64),
    },
  };
  const gates = judgeWorkStackGates({ ...subject, reports: [exact, differentSuite] }).gates;
  expect(gates.find(gate => gate.gate === "G3")).toMatchObject({ outcome: "pass" });
  expect(gates.find(gate => gate.gate === "G4"))
    .toMatchObject({ outcome: "pass", reason: expect.stringContaining(reportFile) });
});

it("does not fall back to older passing evidence after an exact rerun fails", () => {
  const { subject, exact } = enterpriseSearch();
  const report = {
    ...exact.report, finishedAt: "2026-10-10T00:00:00.000Z",
    subject: {
      ...exact.report.subject,
      results: exact.report.subject.results.filter(row => row.caseId !== "E1"),
    },
  };
  const gates = judgeWorkStackGates({
    ...subject, reports: [exact, { path: "newer-exact-incomplete.json", report }],
  }).gates;
  expect(gates.find(gate => gate.gate === "G4")).toMatchObject({
    outcome: "fail", reasonCode: "CASE_FAILED", reason: expect.stringContaining("newer-exact-incomplete.json"),
  });
  expect(gates.find(gate => gate.gate === "G5")).toMatchObject({ outcome: "fail", reasonCode: "PRIOR_GATE_FAILED" });
});

it.each(["missing", "duplicate", "other-suite-case"] as const)("rejects a comparator with a %s case result", mutation => {
  const { subject, exact } = enterpriseSearch();
  expect(judgeWorkStackGates({ ...subject, reports: [exact] }).gates.find(gate => gate.gate === "G5"))
    .toMatchObject({ outcome: "pass" });
  const baseline = exact.report.baseline;
  if (!baseline || baseline.results.length < 2) throw new Error("Expected an archived comparison");
  const results = [...baseline.results];
  if (mutation === "missing") results.pop();
  if (mutation === "duplicate") results[1] = results[0]!;
  if (mutation === "other-suite-case") results[1] = { ...results[1]!, caseId: "previous-suite-case" };

  const result = judgeWorkStackGates({
    ...subject, reports: [{ ...exact, report: { ...exact.report, baseline: { ...baseline, results } } }],
  });
  expect(result.gates.find(gate => gate.gate === "G4")).toMatchObject({ outcome: "pass" });
  expect(result.gates.find(gate => gate.gate === "G5")).toMatchObject({
    outcome: "fail", reasonCode: "NO_BASELINE", reason: expect.stringContaining("exactly one result per suite case"),
  });
  expect(result.status?.baselinePassed).toBeNull();
});
