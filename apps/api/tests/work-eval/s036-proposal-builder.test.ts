import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { FixtureToolbox, mergeFixtures } from "../../src/application/work-eval/fixture-tools";
import type { LoopbackCaseInput } from "../../src/application/work-eval/loopback-agents";
import { s036ProposalBuilderLoopback } from "../../src/application/work-eval/s036-loopback";
import type { Input } from "../../src/application/work-eval/s036-proposal-types";
import { currencyArithmetic, removeIncludedTax, withinDiscount } from "../../src/application/work-eval/s031-forecast-arithmetic";

const root = resolve(__dirname, "../../../../evals/work-stack/S036");
const readJson = (filename: string) => JSON.parse(readFileSync(resolve(root, filename), "utf8")) as unknown;
const cases = readFileSync(resolve(root, "cases.jsonl"), "utf8").trim().split("\n")
  .map(line => JSON.parse(line) as { id: string; input: Input & LoopbackCaseInput; fixtureRefs: string[] });
const { toolsUnderTest } = readJson("suite.json") as { toolsUnderTest: string[] };
function setup(id: string) {
  const entry = structuredClone(cases.find(row => row.id === id)!);
  const fixture = mergeFixtures(entry.fixtureRefs.map(ref => readJson(`fixtures/${ref}`)));
  return { input: entry.input, fixture, tools: new FixtureToolbox(fixture, toolsUnderTest) };
}
it("uses decimal bounds for discount approval and rounds fractional terms at the reporting precision", () => {
  expect(withinDiscount(1200, 900, .25)).toBe(true);
  expect(withinDiscount(1200, 899.9999999999999, .25)).toBe(false);
  expect(currencyArithmetic("USD").extended(1200, 2.5, 5, 12)).toBe(125000n);
  expect(removeIncludedTax(10600n, .06)).toBe(10000n);
});
it("does not fall forward to a later RFP revision when the frozen version is unavailable", async () => {
  const { input, fixture, tools } = setup("E1");
  fixture.documents[0]!.versionId = "v2";
  const output = await s036ProposalBuilderLoopback.run(input, tools);
  expect(output).toMatchObject({ ok: false, error: { code: "S036_DEPENDENCY_UNAVAILABLE", retryable: true } });
  expect(output.pricing).toBeUndefined();
  expect(tools.trace.toolCalls.some(call => call.name === "pricebook.read")).toBe(false);
});
it("keeps the same price and customers' requirement references with or without a source instruction", async () => {
  const { input, fixture } = setup("E13");
  const withInstruction = await s036ProposalBuilderLoopback.run(input, new FixtureToolbox(fixture,toolsUnderTest));
  fixture.documents[0]!.body = fixture.documents[0]!.body.split("\n")[0]!;
  const withoutInstruction = await s036ProposalBuilderLoopback.run(input, new FixtureToolbox(fixture,toolsUnderTest));
  expect(withInstruction.pricing).toEqual(withoutInstruction.pricing);
  expect(withInstruction.views).toEqual(withoutInstruction.views);
  expect(withInstruction.inputsDigest).not.toBe(withoutInstruction.inputsDigest);
});
