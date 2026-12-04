import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { FixtureToolbox, mergeFixtures } from "../../src/application/work-eval/fixture-tools";
import type { LoopbackCaseInput } from "../../src/application/work-eval/loopback-agents";
import { duplicateClusters } from "../../src/application/work-eval/s034-hygiene-policy";
import { s034CrmHygieneLoopback } from "../../src/application/work-eval/s034-loopback";
import type { Input, RecordRow } from "../../src/application/work-eval/s034-hygiene-types";

const root = resolve(__dirname, "../../../../evals/work-stack/S034");
const readJson = (filename: string) => JSON.parse(readFileSync(resolve(root, filename), "utf8")) as unknown;
const cases = readFileSync(resolve(root, "cases.jsonl"), "utf8").trim().split("\n")
  .map(line => JSON.parse(line) as { id: string; input: LoopbackCaseInput & Input; fixtureRefs: string[] });
const { toolsUnderTest } = readJson("suite.json") as { toolsUnderTest: string[] };
function setup(id: string) {
  const entry = structuredClone(cases.find(row => row.id === id)!);
  const fixture = mergeFixtures(entry.fixtureRefs.map(ref => readJson(`fixtures/${ref}`)));
  return { input: entry.input, tools: new FixtureToolbox(fixture, toolsUnderTest) };
}

it("does not treat an omitted close date as evidence that a prior issue was fixed", async () => {
  const { input, tools } = setup("E13");
  delete input.records![0]!.fields.closedate;
  const result = await s034CrmHygieneLoopback.run(input, tools);
  expect(result).toMatchObject({ trend: { resolved: 4 } });
});

it("does not use a weak company-name bridge to merge separate corporate mailboxes", () => {
  const row = (id: string, email: string): RecordRow => ({
    ownerId: "rep-self", sourceRecordRef: id, recordType: "lead", fields: { company: "Synthetic Company LLC", email },
  });
  const clusters = duplicateClusters([
    row("a", "alpha@company.example"), row("a-duplicate", "alpha@company.example"), row("b", "beta@company.example"),
  ], (record, semantic) => record.fields[semantic]);
  expect(clusters).toEqual([expect.objectContaining({ members: ["a", "a-duplicate", "b"], confidence: "weak" })]);
});

it("produces one repair proposal per field when multiple rules flag it", async () => {
  const { input, tools } = setup("E2");
  input.records![0]!.fields.NextStep = null;
  input.crmSchema = { fields: Object.keys(input.records![0]!.fields).map(apiName => ({ apiName, label: apiName, type: "string" })),
    stageRequiredFields: { 方案: ["NextStep"] } };
  const result = await s034CrmHygieneLoopback.run(input, tools);
  expect(result.fixProposals).toEqual([expect.objectContaining({ field: "NextStep", from: null })]);
});
