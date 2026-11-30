import { resolve } from "node:path";
import { expect, it } from "vitest";
import { checkD040AssessmentPacket } from "../../scripts/check-d040-assessment-packet";

const root = resolve(import.meta.dirname, "../../../..");
it.each(["S162", "S158"] as const)("reports the unresolved input gaps for %s without a gate decision", id => {
  const packet = checkD040AssessmentPacket(id, resolve(root, "evals/work-stack", id));
  expect(packet).toMatchObject({
    structurallyComplete: false,
    independentReviewVerified: false,
    comparatorExecutionVerified: false,
    formalGateDecision: null,
    checks: {
      exactVersion: true,
      coverageGaps: ["permission-denial", "prompt-injection"],
      comparatorTools: "missing",
      reportIdentity: "missing",
      completeLoopback: false,
      subjectCaseSet: false,
      baselineCaseSet: false,
    },
  });
});

it("rejects a packet from the other D040 subject", () => {
  expect(checkD040AssessmentPacket("S162", resolve(root, "evals/work-stack/S158"))).toMatchObject({
    structurallyComplete: false,
    suiteIssues: [expect.objectContaining({ path: "stableId" })],
  });
});

it("rejects an existing complete report with a different subject identity", () => {
  const packet = checkD040AssessmentPacket("S158", resolve(root, "evals/work-stack/S158"),
    resolve(root, "evals/work-stack/S003/reports/S003-20261001T071444-f3e91b.json"));
  expect(packet).toMatchObject({
    structurallyComplete: false,
    checks: {
      reportIdentity: "wrong-identity",
      reportIdentityDifferences: expect.arrayContaining(["stableId", "subjectVersionDigest", "graderVersion"]),
      subjectCaseSet: false,
    },
    formalGateDecision: null,
  });
});
