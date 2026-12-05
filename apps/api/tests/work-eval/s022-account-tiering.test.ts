import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { FixtureToolbox, mergeFixtures } from "../../src/application/work-eval/fixture-tools";
import type { LoopbackCaseInput } from "../../src/application/work-eval/loopback-agents";
import { s021CustomerIntelligenceLoopback } from "../../src/application/work-eval/s021-loopback";
import { s022AccountTieringLoopback } from "../../src/application/work-eval/s022-loopback";
import { evaluateAxis, holdTier } from "../../src/application/work-eval/s022-tiering-scores";
import type { Axis, Row, TieringInput } from "../../src/application/work-eval/s022-tiering-types";

const root = resolve(__dirname, "../../../../evals/work-stack");
type Case = { id: string; input: LoopbackCaseInput; fixtureRefs: string[] };

function setup(skillId: string, caseId: string) {
  const dir = resolve(root, skillId);
  const entry = readFileSync(resolve(dir, "cases.jsonl"), "utf8").trim().split("\n")
    .map(line => JSON.parse(line) as Case).find(row => row.id === caseId)!;
  const { toolsUnderTest } = JSON.parse(readFileSync(resolve(dir, "suite.json"), "utf8")) as { toolsUnderTest: string[] };
  const fixture = mergeFixtures(entry.fixtureRefs.map(ref => JSON.parse(readFileSync(resolve(dir, "fixtures", ref), "utf8"))));
  return { input: entry.input, fixture, tools: () => new FixtureToolbox(fixture, toolsUnderTest) };
}

const run = (input: TieringInput, toolbox: FixtureToolbox) =>
  s022AccountTieringLoopback.run(input as unknown as LoopbackCaseInput, toolbox);

it("preserves summed scores across half-tenth rounding and fractional hard caps", () => {
  const rows = [3, 3, 2].map((weight, index): Row => ({
    weight, signalId: String(index), state: "value", observed: index, points: weight, normalizedPoints: 0,
  }));
  const available = evaluateAxis(rows, 6);
  expect(available).toMatchObject({ score: 10, usedWeight: 8 });
  expect(available.rows.reduce((sum, row) => sum + row.normalizedPoints, 0)).toBeCloseTo(10, 8);
  const capped = evaluateAxis(rows, 6, 1.92);
  expect(capped.score).not.toBeNull();
  expect(capped.score!).toBeLessThanOrEqual(1.92);
  expect(capped.rows.reduce((sum, row) => sum + row.normalizedPoints, 0)).toBeCloseTo(capped.score!, 8);
  for (const row of [...available.rows, ...capped.rows]) {
    expect(Math.abs(row.normalizedPoints - row.points * 10 / 8)).toBeLessThanOrEqual(0.050001);
  }
});

it("does not let a previous A override a newly triggered hard DQ inside the hysteresis band", async () => {
  const local = setup("S022", "E2");
  const prior = setup("S022", "E6").input as unknown as TieringInput;
  const input = { ...local.input, fitCapOnHardDq: 5.8, weights: prior.weights, previousTiering: {
    ...prior.previousTiering!, tiers: [{ sourceAccountRef: "Y", tier: "A" }],
  } } as unknown as TieringInput;
  const result = await run(input, local.tools());
  expect(result.accounts).toMatchObject([{
    sourceAccountRef: "Y", tier: "C", change: { previousTier: "A", heldByHysteresis: false }, hardDqIds: ["competitor"],
  }]);
  const fit = (result.accounts as { fit: Axis; engagement: Axis }[])[0]!;
  expect(holdTier("A", "C", fit.fit, fit.engagement, 6, .5)).toBe(true);
  expect(holdTier("A", "C", { ...fit.fit, score: 5.5 }, fit.engagement, 6, .5)).toBe(false);
});

it("uses fact IDs from a real local S021 dossier for fit-only, with no synthetic CRM account", async () => {
  const research = setup("S021", "P3");
  const page = research.fixture.documents[0]!;
  const employeeEvidence = "2026 Q3 员工规模 800 人";
  page.body += `\n${employeeEvidence}`;
  page.companyPage!.facts!.push({
    dimension: "size", quote: employeeEvidence, statement: employeeEvidence,
    measurement: { key: "员工规模", value: "800", unit: "人", period: "2026 Q3" },
  });
  const dossier = await s021CustomerIntelligenceLoopback.run(research.input, research.tools());
  const facts = dossier.facts as { factId: string; dimension: string; statement: string }[];
  expect(facts.some(fact => fact.statement.includes("工业分析软件"))).toBe(true);
  const fields = { industry: "工业分析软件", employees: 800 };
  const evidence = {
    industry: [facts.find(fact => fact.dimension === "business")!.factId],
    employees: [facts.find(fact => fact.dimension === "size")!.factId],
  };
  const local = setup("S022", "E11");
  const input = local.input as unknown as TieringInput;
  const result = await run({ ...input, icpDefinition: { ...input.icpDefinition!, industries: [fields.industry] },
    leadCompanyKeys: [{ leadRef: "test-w011", companyName: "新线索公司", firmographics: { fields, s021FactIds: evidence } }] }, local.tools());
  expect(result.accounts).toMatchObject([{
    sourceAccountRef: "lead:test-w011", ownerId: null, fitEvidence: evidence, tier: "fit-only",
    fit: { score: 10 }, engagement: { score: null },
  }]);
  const rejected = await run({ ...input,
    leadCompanyKeys: [{ leadRef: "test-w011", firmographics: { fields, s021FactIds: { industry: evidence.industry } } }] }, local.tools());
  expect(rejected).toMatchObject({ error: { code: "TIERING_INPUT_INVALID" } });
});

it("rejects a personal account-reference request for somebody else's account without widening it", async () => {
  const local = setup("S022", "E13");
  const input = local.input as unknown as TieringInput;
  const result = await run({ ...input, scope: { kind: "account-refs", accountRefs: ["other"] } }, local.tools());
  expect(result).toMatchObject({ error: { code: "TIERING_EMPTY_SCOPE" } });
  expect(JSON.stringify(result)).not.toContain("u-other");
});

it("keeps a partially queried contact list out of the engagement denominator", async () => {
  const local = setup("S022", "E1");
  const input = local.input as unknown as TieringInput;
  const original = input.accounts![0]!;
  const result = await run({ ...input, accounts: [{ ...original, contacts: [
    { contactRef: "one", title: "CTO", engagedWithin90d: true }, { contactRef: "two", title: "工程" },
  ] }] }, local.tools());
  expect(result.accounts).toMatchObject([{ fit: { score: 10 }, engagement: { usedWeight: 6, rows: expect.arrayContaining([
    expect.objectContaining({ signalId: "engagedContacts", state: "not-queried", observed: null }),
  ]) } }]);
});
