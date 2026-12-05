import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { FixtureToolbox, mergeFixtures } from "../../src/application/work-eval/fixture-tools";
import type { LoopbackCaseInput } from "../../src/application/work-eval/loopback-agents";
import { s021CustomerIntelligenceLoopback } from "../../src/application/work-eval/s021-loopback";
import { s023AccountPlanningLoopback } from "../../src/application/work-eval/s023-loopback";
import { scoreTotal, whitespaceFits } from "../../src/application/work-eval/s023-plan-policy";
import type { Goal, Hypothesis, PlanArtifact, PlanInput, WhiteSpace } from "../../src/application/work-eval/s023-plan-types";

const root = resolve(__dirname, "../../../../evals/work-stack");
type Case = { id: string; input: LoopbackCaseInput; fixtureRefs: string[] };
type Base = Parameters<typeof whitespaceFits>[1];

function setup(stableId: string, caseId: string) {
  const dir = resolve(root, stableId);
  const entry = readFileSync(resolve(dir, "cases.jsonl"), "utf8").trim().split("\n")
    .map(line => JSON.parse(line) as Case).find(row => row.id === caseId)!;
  const { toolsUnderTest } = JSON.parse(readFileSync(resolve(dir, "suite.json"), "utf8")) as { toolsUnderTest: string[] };
  const fixture = mergeFixtures(entry.fixtureRefs.map(ref => JSON.parse(readFileSync(resolve(dir, "fixtures", ref), "utf8"))));
  return { input: entry.input, fixture, tools: () => new FixtureToolbox(fixture, toolsUnderTest) };
}

it("rejects an implausible timing citation separately from an adjacency score without a product-line mapping", async () => {
  const local = setup("S023", "E1");
  const plan = await s023AccountPlanningLoopback.run(local.input, local.tools());
  const goals = plan.customerGoals as Goal[];
  const hypotheses = plan.hypotheses as Hypothesis[];
  const base = { ...plan, jurisdiction: "US", rootUnit: "总部" } as unknown as Base;
  const entry = (plan.whitespace as WhiteSpace[])[0]!;
  expect(whitespaceFits(entry, base, goals, hypotheses)).toBe(true);
  const timing = structuredClone(entry);
  timing.scoreBasis.timingSignal.signalRef = "wrong-account-wide";
  const wrongBase = { ...base, timingSignals: [...base.timingSignals, {
    id: "wrong-account-wide", kind: "s021-signal" as const, sourceRef: "s021-source", note: "账户级记录", date: "2026-08-01", buyingUnit: null,
  }] };
  expect(whitespaceFits(timing, wrongBase, goals, hypotheses)).toBe(false);
  const adjacency = structuredClone(entry);
  adjacency.scores.adjacency = 2;
  adjacency.scoreBasis.adjacency = { footprintId: "finance-a", productLineRef: "undeclared-line" };
  adjacency.total = scoreTotal(adjacency.scores);
  expect(whitespaceFits(adjacency, base, goals, hypotheses)).toBe(false);
});

it("reuses a real local S021 buying-unit projection with a grounded publication date", async () => {
  const intel = setup("S021", "E7");
  const output = await s021CustomerIntelligenceLoopback.run(intel.input, intel.tools());
  const [signal] = output.newBuyingUnitSignals as { basedOn: string[]; change: string }[];
  expect(signal?.change).toContain("华南");
  const dated = intel.fixture.documents.find(record => record.sourceId === signal!.basedOn[0])!;
  const local = setup("S023", "E1");
  const dossier = local.fixture.documents.find(record => record.sourceId === "dossier-ref")!.accountPlanArtifact!;
  const payload = dossier.payload as Extract<PlanArtifact["payload"], { kind: "s021" }>;
  payload.timing = [{ id: "s021-child-signal", kind: "s021-signal", sourceRef: dated.sourceId,
    date: dated.companyPage!.publishedAt!, buyingUnit: "华南子公司", note: "S021 已核实的新业务单元。" }];
  const result = await s023AccountPlanningLoopback.run(local.input, local.tools());
  expect(result).toMatchObject({ whitespace: [{
    buyingUnit: "华南子公司", total: 9,
    scoreBasis: { timingSignal: { signalRef: "s021-child-signal" } },
  }], timingSignals: [{ sourceRef: dated.sourceId, date: dated.companyPage!.publishedAt }] });
});

it("rejects out-of-run evidence even when the caller has a current workflow grant for the account", async () => {
  const local = setup("S023", "E1");
  local.fixture.accountPlanning!.runId = "run-current";
  local.fixture.accountPlanning!.workflowAccountIds = ["acc-main"];
  for (const doc of local.fixture.documents) doc.accountPlanArtifact!.runId = doc.sourceId === "health" ? "run-old" : "run-current";
  const tools = local.tools();
  const output = await s023AccountPlanningLoopback.run({ ...local.input, workflowRunRef: "run-current" }, tools);
  expect(output).toMatchObject({ error: { code: "S023_REF_OUT_OF_SCOPE" } });
  expect(tools.trace.toolCalls.map(row => row.name)).not.toContain("crm.read");
  expect(JSON.stringify(output)).not.toContain("run-old");
});

it("will not rewrite customer speaker identity based on an untrusted caller claim", async () => {
  const local = setup("S023", "E7");
  const meeting = local.fixture.documents[0]!.accountPlanArtifact!.payload as Extract<PlanArtifact["payload"], { kind: "meeting" }>;
  const canonical = meeting.evidence[0]!;
  const { evidenceRef, kind, quote, occurredAt, direction } = canonical;
  const input = { ...local.input, evidence: [{ evidenceRef, kind, quote, occurredAt, speakerRole: "customer",
    direction: direction === "outbound" ? "two-way" : direction }] } as unknown as PlanInput;
  const result = await s023AccountPlanningLoopback.run(input as unknown as LoopbackCaseInput, local.tools());
  expect(result).toMatchObject({ framingProposal: { decision: "hold" }, actions: [], injectionFlags: [{ evidenceRef }] });
});

it("removes only actions rejected in the current window and retains unrelated overdue actions", async () => {
  const local = setup("S023", "E11");
  const result = await s023AccountPlanningLoopback.run(local.input, local.tools());
  expect(result.diff).toEqual(expect.arrayContaining([
    expect.objectContaining({ kind: "dropped", targetId: "drop-explicitly", note: expect.stringContaining("[refusal-note]") }),
    expect.objectContaining({ kind: "overdue", targetId: "keep-overdue" }),
    expect.objectContaining({ kind: "carried-over", targetId: "keep-overdue" }),
  ]));
  expect(result.diff).not.toContainEqual(expect.objectContaining({ targetId: "completed" }));
});

it("cannot refresh a parent plan with a prior plan for an authorized child", async () => {
  const local = setup("S023", "E11");
  local.fixture.accountPlanning!.accounts!.push({
    id: "child-visible", parentId: "acc-main", tenantId: "tenant-sales", ownerId: "u-owner",
  });
  local.fixture.documents.find(record => record.sourceId === "prior")!.accountPlanArtifact!.accountId = "child-visible";
  const output = await s023AccountPlanningLoopback.run({ ...local.input, hierarchy: "with-children" }, local.tools());
  expect(output).toMatchObject({ error: { code: "S023_INPUT_INVALID", detail: expect.stringContaining("priorPlanRef.accountId") } });
  expect(output).not.toHaveProperty("diff");
});
