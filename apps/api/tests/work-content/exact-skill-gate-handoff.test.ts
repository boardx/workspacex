import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { WorkEvalSuite, WorkEvalReport } from "@repo/contracts/work-eval";
import { checkExactSkillGateHandoff } from "../../scripts/check-exact-skill-gate-handoff";
import { skillContentDigest, verifySkillStarterPack } from "../../src/domain/skill/starter-pack";
import { evalEvidenceDigests } from "../../src/infrastructure/work-eval/fs-eval-suite";

const root = resolve(import.meta.dirname, "../../../..");
const readJson = (path: string) => JSON.parse(readFileSync(resolve(root, path), "utf8"));

it("checks S003 complete identity separately from executor and comparator declarations", () => {
  const directory = "evals/work-stack/S003";
  const suite = WorkEvalSuite.parse(readJson(`${directory}/suite.json`));
  const report = WorkEvalReport.parse(readJson(`${directory}/reports/S003-20261001T071444-f3e91b.json`));
  const pack = verifySkillStarterPack(readJson("skills/starter-packs/work-research/1.0.1.json"), {
    packId: "work-research", packVersion: "1.0.1",
  });
  const subject = pack.skills.find(skill => skill.stableName === "enterprise-search");
  if (!subject || !suite.baseline) throw new Error("missing exact S003 subject or suite baseline");
  expect(subject.semanticVersion).toBe("1.0.1");
  const expected = {
    stableId: suite.stableId, subjectVersionDigest: `sha256:${skillContentDigest(subject)}`,
    graderVersion: suite.graderVersion, ...evalEvidenceDigests(resolve(root, directory)),
  };

  const comparator = { identity: report, subjectToolIds: suite.toolsUnderTest, comparatorToolIds: suite.baseline.tools };
  const actual = checkExactSkillGateHandoff({ expected, report, comparator });
  expect(actual).toMatchObject({
    report: "matches", registration: "missing", comparator: "unequal-declared-tools",
    missingTools: ["wx_project_list", "wx_project_read"], extraTools: [],
  });

  const stale = { ...expected, graderVersion: "previous-grader" };
  expect(checkExactSkillGateHandoff({
    expected, report: stale,
    registration: { identity: stale, executorRef: "synthetic-fixture" },
    comparator: { ...comparator, identity: stale },
  })).toMatchObject({
    report: "wrong-identity", registration: "wrong-identity", comparator: "wrong-identity",
    registrationDifferences: ["graderVersion"], comparatorDifferences: ["graderVersion"],
  });
  expect(checkExactSkillGateHandoff({
    expected, report,
    registration: { identity: expected, executorRef: "synthetic-fixture" },
    comparator: { ...comparator, comparatorToolIds: [...suite.toolsUnderTest].reverse() },
  })).toMatchObject({ report: "matches", registration: "matches", comparator: "equal-declared-tools" });

  if (process.env.WORK_STACK_SKILL_HANDOFF_EVIDENCE) {
    writeFileSync(process.env.WORK_STACK_SKILL_HANDOFF_EVIDENCE, JSON.stringify({
      expected, runId: report.runId, actual,
      scope: "metadata handoff only; no direct runner qualification or proof of feature parity",
      approval: null, formalGateDecision: null,
    }, null, 2) + "\n");
  }
});
