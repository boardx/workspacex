import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { FixtureToolbox, mergeFixtures } from "../../src/application/work-eval/fixture-tools";
import type { LoopbackCaseInput } from "../../src/application/work-eval/loopback-agents";
import { buckets, changesSince, currencyArithmetic } from "../../src/application/work-eval/s031-forecast-arithmetic";
import type { FinanceRow, Input } from "../../src/application/work-eval/s031-forecast-types";
import { s031ForecastLoopback } from "../../src/application/work-eval/s031-loopback";

const root = resolve(__dirname, "../../../../evals/work-stack/S031");
type Case = { id: string; input: LoopbackCaseInput; fixtureRefs: string[] };
const readJson = (filename: string) => JSON.parse(readFileSync(resolve(root, filename), "utf8")) as unknown;
const cases = readFileSync(resolve(root, "cases.jsonl"), "utf8").trim().split("\n").map(line => JSON.parse(line) as Case);
const { toolsUnderTest } = readJson("suite.json") as { toolsUnderTest: string[] };
function setup(id: string) {
  const entry = cases.find(row => row.id === id)!;
  const fixture = mergeFixtures(entry.fixtureRefs.map(ref => readJson(`fixtures/${ref}`)));
  return { input: structuredClone(entry.input) as LoopbackCaseInput & Input, fixture, tools: new FixtureToolbox(fixture, toolsUnderTest) };
}

it("reconciles decimal fluctuations exactly at the reporting currency precision", () => {
  const math = currencyArithmetic("CNY");
  const row = (id: string, amount: number): FinanceRow => ({ id, amount: math.minor(amount), category: "commit", eligible: true, closeDate: "2026-09-28" });
  const prior = Array.from({ length: 500 }, (_, index) => row(`row-${index}`, 10.075));
  const current = prior.map(item => row(item.id, 10.065));
  const bridge = changesSince(prior, current);
  expect(bridge.balanced).toBe(true);
  expect(math.money(bridge.netChange).amount).toBe(-5);
  expect(math.money(buckets(current).totals.commit).amount).toBe(5035);
});

it("holds unrelated current values constant in deal-impact even when the snapshot differs", async () => {
  const { input, tools } = setup("E10");
  input.priorSnapshot!.opportunities.find(row => row.opportunityId === "stays")!.amount = 90000;
  const output = await s031ForecastLoopback.run(input, tools);
  expect(output).toMatchObject({
    dealImpact: { before: { commit: { amount: 650000 } }, after: { commit: { amount: 50000 } } },
    delta: { bridge: { priorCommit: { amount: 690000 }, currentCommit: { amount: 50000 } } },
  });
});

it("rejects a fabricated owner when a caller-supplied row conflicts with tenant ownership", async () => {
  const { input, fixture, tools } = setup("E5");
  const inaccessible = fixture.forecasting!.crm!.opportunities.find(row => row.opportunityId === "scope-private")!;
  input.opportunities = [{ ...inaccessible, ownerId: "rep-self" }];
  input.amountField = "ACV";
  const output = await s031ForecastLoopback.run(input, tools);
  expect(output).toMatchObject({ error: { code: "FORECAST_EMPTY_SCOPE" } });
  expect(JSON.stringify(output)).not.toContain("990771");
});
