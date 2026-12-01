import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { suiteCoverageGaps } from "@repo/contracts/work-eval";
import { S086_VERSION_DIGEST } from "../src/application/work-eval/s086-runtime-subject";
import { judgeWorkStackGates } from "../src/application/work-eval/work-stack-gates";
import { collectGateSubjects } from "../src/infrastructure/work-eval/fs-work-stack-gates";

const versionDigests = {
  "0.1.0": S086_VERSION_DIGEST,
  "0.4.0": "sha256:3a9e0ae3d6652b60df8cd8c891c5969ac50caf715d5888f754db8d3bade7a05d",
} as const;
type AssessmentVersion = keyof typeof versionDigests;

export function checkS086ExactAssessmentPacket(repoRoot: string, evalsRoot?: string, version: AssessmentVersion = "0.1.0") {
  const subject = collectGateSubjects(repoRoot, evalsRoot).find(row =>
    row.stableId === "S086" && row.versionDigest === versionDigests[version]);
  if (!subject) {
    throw new Error(`S086 ${version} exact subject is unavailable`);
  }
  const { gates, status } = judgeWorkStackGates(subject);
  const suite = subject.suite;
  const report = subject.reports.find(row => row.path === status?.evidenceReportPath)?.report;
  const tools = suite.state === "ok" ? suite.suite.toolsUnderTest : [];
  const baselineTools = suite.state === "ok" ? suite.suite.baseline?.tools : undefined;
  const exactToolScope = baselineTools !== undefined && tools.length === baselineTools.length &&
    new Set(tools).size === tools.length && new Set(baselineTools).size === baselineTools.length &&
    tools.every(tool => baselineTools.includes(tool));
  return {
    stableId: subject.stableId, version, subjectVersionDigest: subject.versionDigest,
    suiteState: suite.state,
    subjectEvidence: report ? {
      runId: report.runId, reportPath: status?.evidenceReportPath,
      suiteDigest: report.suiteDigest, fixturesDigest: report.fixturesDigest, graderVersion: report.graderVersion,
      passed: status?.subjectPassed, total: status?.deterministicTotal,
    } : null,
    coverageGaps: suite.state === "ok" ? suiteCoverageGaps(suite.cases) : null,
    comparison: {
      subjectTools: tools, baselineTools: baselineTools ?? null, exactToolScope,
      baselineResultPresent: report?.baseline !== undefined && report.baseline !== null,
      baselineUsableByGate: status?.baselinePassed !== null && status?.baselinePassed !== undefined,
    },
    gateDiagnostics: gates.map(({ gate, outcome, reasonCode, reason }) => ({ gate, outcome, reasonCode, reason })),
    packetComplete: !!report && exactToolScope && gates.slice(0, 5).every(gate => gate.outcome === "pass") &&
      status?.baselinePassed !== null && status?.baselinePassed !== undefined,
    independentReviewerVerified: false, independentRegistrationVerified: false, gateWriteback: false,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const requestedVersion = args[0]?.startsWith("--version=") ? args.shift()!.slice("--version=".length) : "0.1.0";
  const [evalsRoot, ...extra] = args;
  if ((requestedVersion !== "0.1.0" && requestedVersion !== "0.4.0") || extra.length) {
    console.error("usage: tsx check-s086-exact-assessment-packet.ts [--version=0.1.0|0.4.0] [eval-root]");
    process.exitCode = 2;
  } else {
    try {
      const result = checkS086ExactAssessmentPacket(fileURLToPath(new URL("../../../", import.meta.url)), evalsRoot && resolve(evalsRoot), requestedVersion);
      console.log(JSON.stringify(result, null, 2));
      process.exitCode = result.packetComplete ? 0 : 1;
    } catch (error) {
      console.error(error instanceof Error ? error.message : "Packet unavailable");
      process.exitCode = 2;
    }
  }
}
