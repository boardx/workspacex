import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { ChooseOptionArgs } from "@repo/contracts/agent-interrupts";
import { expect, it } from "vitest";
import { FixtureToolbox, mergeFixtures } from "../../src/application/work-eval/fixture-tools";
import type { LoopbackCaseInput } from "../../src/application/work-eval/loopback-agents";
import { compareWeights } from "../../src/application/work-eval/s012-decision-policy";
import { s012DecisionBriefLoopback } from "../../src/application/work-eval/s012-loopback";
import { s171EvidenceReviewLoopback } from "../../src/application/work-eval/s171-loopback";
import { s010RiskAssessmentLoopback } from "../../src/application/work-eval/s010-loopback";
import type { DecisionArtifact } from "../../src/application/work-eval/s012-fixture";

const root = resolve(__dirname, "../../../../evals/work-stack");
type Case = { id: string; input: LoopbackCaseInput; fixtureRefs: string[] };

function setup(stableId: string, caseId: string) {
  const dir = resolve(root, stableId);
  const { toolsUnderTest } = JSON.parse(readFileSync(resolve(dir, "suite.json"), "utf8")) as { toolsUnderTest: string[] };
  const entry = readFileSync(resolve(dir, "cases.jsonl"), "utf8").trim().split("\n")
    .map(line => JSON.parse(line) as Case).find(row => row.id === caseId)!;
  const fixture = mergeFixtures(entry.fixtureRefs.map(ref => JSON.parse(readFileSync(resolve(dir, "fixtures", ref), "utf8"))));
  return { input: entry.input, fixture, toolbox: () => new FixtureToolbox(fixture, toolsUnderTest) };
}

it("uses a real local S171 review and withholds a claim if any of its sources is unreadable by the target audience", async () => {
  const review = setup("S171", "E1");
  const report = await s171EvidenceReviewLoopback.run(review.input, review.toolbox());
  type Claim = Extract<DecisionArtifact, { kind: "claims" }>["claims"][number];
  const sourceClaims = report.claims as (Omit<Claim, "sourceIds"> & { links: { evidenceId: string }[] })[];
  const projected = sourceClaims.map(({ claimId, certainty, allowedAssertion, links }) => ({
    claimId, certainty, allowedAssertion, sourceIds: [...new Set(links.map(link => link.evidenceId))],
  }));
  expect(projected).toContainEqual(expect.objectContaining({ claimId: "Q1-observation", certainty: "high" }));
  expect(projected).toContainEqual(expect.objectContaining({ claimId: "Q1", certainty: "very-low" }));
  const local = setup("S012", "E1");
  const envelope = local.fixture.documents.find(document => document.sourceId === "s171-report")!;
  envelope.decisionArtifact = { kind: "claims", claims: projected };
  const sourceIds = [...new Set(projected.flatMap(claim => claim.sourceIds))];
  for (const sourceId of sourceIds) {
    local.fixture.documents.push({ sourceId, versionId: "v1", title: "已重读报告来源", body: "不可披露的来源标记 SOURCE-TEXT",
      decisionArtifact: { kind: "citation", deniedAudience: sourceId === "weekly-2" ? ["u-reader"] : [] } });
  }
  for (const row of local.fixture.decisionBrief!.assessments!) {
    row.basis.id = row.criterionId === "cost" ? "Q1-observation" : "Q1";
  }
  const open = await s012DecisionBriefLoopback.run(local.input, local.toolbox());
  const limited = await s012DecisionBriefLoopback.run({ ...local.input, claimedAudienceUserIds: ["u-reader"] }, local.toolbox());
  expect(open).toMatchObject({ recommendation: { kind: "recommend-conditional", ceilingApplied: { minLoadBearingCertainty: "very-low" } } });
  expect(limited).toMatchObject({ recommendation: { kind: "defer-for-information", ceilingApplied: { minLoadBearingCertainty: "unknown-present" } },
    omittedBasis: [{ optionId: "A", criterionId: "speed", reason: "unauthorized" }] });
  expect(limited.audienceDigest).not.toBe(open.audienceDigest);
  expect(JSON.stringify(limited)).not.toMatch(/SOURCE-TEXT|weekly-2/u);
});

it("accepts a risk reassessment only when its output is readable and projects UI options through the actual contract", async () => {
  const local = setup("S012", "E11");
  const initial = await s012DecisionBriefLoopback.run(local.input, local.toolbox());
  expect(initial).toMatchObject({ status: "provisional-pending-risk" });
  expect(ChooseOptionArgs.safeParse({ requestId: "r1", options: initial.optionCardProjection }).success).toBe(true);
  const risks = setup("S010", "E9");
  const report = await s010RiskAssessmentLoopback.run(risks.input, risks.toolbox());
  const riskId = String(report.assessmentId);
  const rows = report.risks as Extract<DecisionArtifact, { kind: "risk" }>["risks"];
  expect(rows.some(row => row.appliesToOptionIds.includes("A"))).toBe(true);
  const revised = { ...local.input, riskAssessmentId: riskId, revisionOf: initial.briefId };
  expect(await s012DecisionBriefLoopback.run(revised, local.toolbox())).toMatchObject({ error: { code: "S012_UPSTREAM_MISSING" } });
  local.fixture.documents.push({ sourceId: riskId, versionId: "v1", title: "合成风险结果", body: "",
    decisionArtifact: { kind: "risk", risks: rows } });
  expect(await s012DecisionBriefLoopback.run(revised, local.toolbox())).toMatchObject({
    status: "ready", revisionOf: initial.briefId, riskHandoff: { pending: false, riskAssessmentId: riskId },
  });
  const record = local.fixture.documents.at(-1)!.decisionArtifact as Extract<DecisionArtifact, { kind: "risk" }>;
  record.risks = [{ level: "critical", appliesToOptionIds: ["A"] }];
  const critical = await s012DecisionBriefLoopback.run(revised, local.toolbox());
  expect(critical).toMatchObject({ recommendation: { optionId: "A", rationale: expect.stringContaining("critical") } });
});

it("binds handoff to the server-side human selection and refuses screened-out options", async () => {
  const local = setup("S012", "E3");
  const prior = await s012DecisionBriefLoopback.run(local.input, local.toolbox());
  const priorId = String(prior.briefId);
  const rows = prior.options as Extract<DecisionArtifact, { kind: "prior" }>["options"];
  const record: Extract<DecisionArtifact, { kind: "prior" }> = {
    kind: "prior", options: rows, screenedOut: [{ optionId: "C" }], assumptions: [],
    recommendation: { optionId: "A" }, authorizedInterrupt: { requestId: "interrupt-01", selectedOptionId: "A" },
  };
  local.fixture.documents.push({ sourceId: priorId, versionId: "v1", title: "已审阅的上一版", body: "", decisionArtifact: record });
  const input = { mode: "handoff", request: "交接人工选择", revisionOf: priorId, selectedOptionId: "A" } as unknown as LoopbackCaseInput;
  expect(await s012DecisionBriefLoopback.run(input, local.toolbox())).toMatchObject({
    selectedOptionId: "A", selectedBy: "choose_execution_option", recommendationWasFollowed: true, interruptRequestId: "interrupt-01",
  });
  for (const selectedOptionId of ["C", "base"]) {
    expect(await s012DecisionBriefLoopback.run({ ...input, selectedOptionId }, local.toolbox()))
      .toMatchObject({ error: { code: "S012_SELECTED_OPTION_NOT_FOUND" } });
  }
});

it("crosses the computed flip point in both directions without exposing utility scores", () => {
  const options = [
    { optionId: "A", values: { cost: -.45, speed: .55 } }, { optionId: "B", values: { cost: .45, speed: -.55 } },
    { optionId: "base", values: { cost: 0, speed: 0 } },
  ];
  const compare = (weight: number) => compareWeights([
    { criterionId: "cost", weight }, { criterionId: "speed", weight: 1 - weight },
  ], options);
  expect(compare(.50)).toMatchObject({ optionId: "A", sensitivity: [{ criterionId: "cost", flipPoint: .05, fragile: true }, { criterionId: "speed", flipPoint: -.05, fragile: true }] });
  expect(compare(.549)?.optionId).toBe("A");
  expect(compare(.551)?.optionId).toBe("B");
  expect(compare(.55)).toBeNull();
  expect(JSON.stringify(compare(.5))).not.toContain("score");
});

it("screens costs above the actual inclusive budget boundary", async () => {
  const local = setup("S012", "E3");
  const budget = local.fixture.decisionBrief!.numericConstraints![0]!;
  expect(budget.valuesByOption.C).toBe(2_600_000);
  const evaluated = () => s012DecisionBriefLoopback.run(local.input, local.toolbox());
  expect(await evaluated()).toMatchObject({ screenedOut: [{ optionId: "C", reason: "violates-constraint" }] });
  budget.valuesByOption.C = 2_000_000;
  const atLimit = await evaluated();
  expect(atLimit.options).toContainEqual(expect.objectContaining({ optionId: "C", constraintCheck: [{ constraintId: "budget", satisfied: true }] }));
  budget.valuesByOption.C++;
  expect(await evaluated()).toMatchObject({ screenedOut: [{ optionId: "C", reason: "violates-constraint" }] });
});
