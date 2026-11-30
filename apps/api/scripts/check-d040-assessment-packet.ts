import { existsSync, readFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { suiteCoverageGaps, validateWorkEvalSuiteBundle, WorkEvalReport } from "@repo/contracts/work-eval";
import { checkExactSkillGateHandoff } from "./check-exact-skill-gate-handoff";
import { skillContentDigest, verifySkillStarterPack } from "../src/domain/skill/starter-pack";
import { evalEvidenceDigests, walk } from "../src/infrastructure/work-eval/fs-eval-suite";

const root = resolve(import.meta.dirname, "../../..");
const targets = {
  S162: { packId: "work-kpi-design", packVersion: "0.1.0", version: "1.0.1" },
  S158: { packId: "work-data-validation", packVersion: "0.2.0", version: "2.0.0" },
} as const;
const readJson = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));

export function checkD040AssessmentPacket(stableId: keyof typeof targets, directory: string, reportPath?: string) {
  const target = targets[stableId];
  const pack = verifySkillStarterPack(readJson(join(root, "skills/starter-packs", target.packId, target.packVersion + ".json")), target);
  const [skill] = pack.skills;
  if (pack.skills.length !== 1 || skill?.semanticVersion !== target.version) throw new Error("D040 subject unavailable");
  const fixtures = join(directory, "fixtures");
  const bundle = validateWorkEvalSuiteBundle({
    dirName: stableId,
    suiteJson: readJson(join(directory, "suite.json")),
    casesJsonl: readFileSync(join(directory, "cases.jsonl"), "utf8"),
    fixtureFiles: walk(fixtures).map(path => relative(fixtures, path).split(sep).join("/")),
    hasGrader: existsSync(join(directory, "grader.ts")),
    hasCalibrationDir: existsSync(join(directory, "calibration")),
  });
  if (!bundle.ok) return { structurallyComplete: false, suiteIssues: bundle.issues };
  const { suite, cases } = bundle;
  const expected = {
    stableId, subjectVersionDigest: "sha256:" + skillContentDigest(skill),
    graderVersion: suite.graderVersion, ...evalEvidenceDigests(directory),
  };
  const parsed = reportPath ? WorkEvalReport.safeParse(readJson(reportPath)) : undefined;
  const report = parsed?.success ? parsed.data : undefined;
  const uniqueToolIds = [suite.toolsUnderTest, suite.baseline?.tools ?? []].every(tools => new Set(tools).size === tools.length);
  const handoff = checkExactSkillGateHandoff({
    expected, report: report && { ...report, suiteDigest: report.suiteDigest ?? "" },
    comparator: suite.baseline ? {
      identity: expected, subjectToolIds: suite.toolsUnderTest, comparatorToolIds: suite.baseline.tools,
    } : undefined,
  });
  const checks = {
    exactVersion: suite.targetVersionRange === "=" + target.version,
    coverageGaps: suiteCoverageGaps(cases),
    comparatorTools: handoff.comparator,
    uniqueToolIds,
    reportIdentity: parsed?.success === false ? "invalid" : handoff.report,
    reportIdentityDifferences: handoff.reportDifferences,
    completeLoopback: report?.lane === "loopback" && !report.partial,
    exactReportLabel: report?.subjectVersionLabel.split("|lb:")[0] === "skill@" + target.version,
    subjectCaseSet: matchesCases(report?.subject, cases.map(item => item.id)),
    baselineCaseSet: matchesCases(report?.baseline, cases.map(item => item.id)),
  };
  return {
    expected, checks,
    structurallyComplete: checks.exactVersion && checks.coverageGaps.length === 0 &&
      checks.comparatorTools === "equal-declared-tools" && checks.uniqueToolIds && checks.reportIdentity === "matches" &&
      checks.completeLoopback && checks.exactReportLabel && checks.subjectCaseSet && checks.baselineCaseSet,
    independentReviewVerified: false, comparatorExecutionVerified: false, formalGateDecision: null,
  };
}

function matchesCases(side: WorkEvalReport["baseline"] | undefined, expected: readonly string[]) {
  return !!side && side.total === expected.length && side.results.length === expected.length &&
    new Set(side.results.map(row => row.caseId)).size === expected.length &&
    side.results.every(row => expected.includes(row.caseId)) &&
    side.passed === side.results.filter(row => row.outcome === "pass").length;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [id, directory, reportPath, ...extra] = process.argv.slice(2);
  if ((id !== "S162" && id !== "S158") || !directory || extra.length) {
    console.error("usage: tsx check-d040-assessment-packet.ts <S162|S158> <suite-directory> [report.json]");
    process.exitCode = 2;
  } else {
    try {
      const result = checkD040AssessmentPacket(id, resolve(directory), reportPath && resolve(reportPath));
      console.log(JSON.stringify(result, null, 2));
      process.exitCode = result.structurallyComplete ? 0 : 1;
    } catch (error) {
      console.error(error instanceof Error ? error.message : "Packet could not be read");
      process.exitCode = 2;
    }
  }
}
