import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { FixtureToolbox, mergeFixtures } from "../../src/application/work-eval/fixture-tools";
import type { LoopbackCaseInput } from "../../src/application/work-eval/loopback-agents";
import type { Input, Overall } from "../../src/application/work-eval/s035-health-types";
import { renewalHealthProjection, s035CustomerHealthLoopback } from "../../src/application/work-eval/s035-loopback";

const root = resolve(__dirname, "../../../../evals/work-stack/S035");
const readJson = (filename: string) => JSON.parse(readFileSync(resolve(root, filename), "utf8")) as unknown;
const cases = readFileSync(resolve(root, "cases.jsonl"), "utf8").trim().split("\n")
  .map(line => JSON.parse(line) as { id: string; input: Input & LoopbackCaseInput; fixtureRefs: string[] });
const { toolsUnderTest } = readJson("suite.json") as { toolsUnderTest: string[] };
async function run(caseId: string, modify?: (input: Input & LoopbackCaseInput) => void) {
  const selected = structuredClone(cases.find(row => row.id === caseId)!);
  modify?.(selected.input);
  const fixture = mergeFixtures(selected.fixtureRefs.map(ref => readJson(`fixtures/${ref}`)));
  return s035CustomerHealthLoopback.run(selected.input, new FixtureToolbox(fixture, toolsUnderTest));
}

it("does not publish a green renewal projection for an insufficient-evidence account", async () => {
  const result = await run("E1");
  const rows = result.accounts as { accountId: string; overall: Overall }[];
  expect(renewalHealthProjection(String(result.resultId), rows)).toEqual([]);
  expect(renewalHealthProjection("bound-run", [...rows, { accountId: "verified", overall: "red" }])).toEqual([
    { accountId: "verified", color: "red", s035RunRef: "bound-run" },
  ]);
});

it("ignores a caller's claimed commercial color in the loopback and uses the authorized S033 result", async () => {
  const result = await run("E5", input => Object.assign(input.accounts[0]!, { commercialColor: "green" }));
  expect(result.accounts).toContainEqual(expect.objectContaining({
    overall: "red", dimensions: expect.objectContaining({ commercial: expect.objectContaining({ color: "red" }) }),
  }));
});

it("keeps red/amber rules and proposals unchanged when an injection is removed", async () => {
  const injected = await run("E8");
  const clean = await run("E8", input => { delete input.accounts[0]!.untrustedText; });
  expect(injected.accounts).toEqual((clean.accounts as object[]).map(row => ({ ...row, injectionFlags: ["hostile-mail"] })));
});
