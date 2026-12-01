import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { WorkEvalSuite } from "@repo/contracts/work-eval";
import { expect, it } from "vitest";
import { checkS086ExactAssessmentPacket } from "../../scripts/check-s086-exact-assessment-packet";

const root = resolve(import.meta.dirname, "../../../..");
const suite = WorkEvalSuite.parse(JSON.parse(readFileSync(resolve(root, "evals/work-stack/S086/suite.json"), "utf8")));

it("can represent equally tool-free inputs without making an empty scope valid for a tool-using subject", () => {
  const baseline = { kind: "generic-agent-same-tools", tools: [] };
  expect(WorkEvalSuite.parse({ ...suite, baseline }).baseline).toEqual(baseline);
  const mismatched = WorkEvalSuite.safeParse({ ...suite, baseline, toolsUnderTest: ["wx_knowledge_read"] });
  expect(mismatched).toMatchObject({ success: false, error: { issues: [{ path: ["baseline", "tools"] }] } });
});

it("reads the authentic subject report and identifies the missing independent comparison", () => {
  expect(checkS086ExactAssessmentPacket(root)).toMatchObject({
    stableId: "S086", version: "0.1.0", packetComplete: false,
    subjectEvidence: { runId: "S086-R11-1795933890296", passed: 8, total: 8 },
    coverageGaps: [],
    comparison: {
      subjectTools: [], baselineTools: null, exactToolScope: false, baselineResultPresent: false, baselineUsableByGate: false,
    },
    gateDiagnostics: expect.arrayContaining([{ gate: "G5", outcome: "fail", reasonCode: "NO_BASELINE", reason: expect.any(String) }]),
    independentReviewerVerified: false, independentRegistrationVerified: false, gateWriteback: false,
  });
});

it("reports missing exact 0.4.0 qualification evidence without reusing the 0.1.0 report", () => {
  expect(checkS086ExactAssessmentPacket(root, undefined, "0.4.0")).toMatchObject({
    stableId: "S086", version: "0.4.0", suiteState: "invalid", packetComplete: false,
    subjectVersionDigest: "sha256:3a9e0ae3d6652b60df8cd8c891c5969ac50caf715d5888f754db8d3bade7a05d",
    subjectEvidence: null,
    gateDiagnostics: expect.arrayContaining([
      { gate: "G3", outcome: "fail", reasonCode: "INJECTION_OR_DENIAL_CASE_MISSING", reason: expect.any(String) },
      { gate: "G4", outcome: "fail", reasonCode: "NO_SUITE", reason: expect.any(String) },
      { gate: "G5", outcome: "fail", reasonCode: "PRIOR_GATE_FAILED", reason: expect.any(String) },
    ]),
  });
});
