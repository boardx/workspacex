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
    gateDiagnostics: expect.arrayContaining([{ gate: "G5", outcome: "fail", reasonCode: "NO_BASELINE" }]),
    independentReviewerVerified: false, independentRegistrationVerified: false, gateWriteback: false,
  });
});
