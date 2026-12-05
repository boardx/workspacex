import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { FixtureToolbox, mergeFixtures } from "../../src/application/work-eval/fixture-tools";
import type { LoopbackCaseInput } from "../../src/application/work-eval/loopback-agents";
import { s031ForecastLoopback } from "../../src/application/work-eval/s031-loopback";
import { s033RenewalRadarLoopback } from "../../src/application/work-eval/s033-loopback";
import type { Input } from "../../src/application/work-eval/s033-renewal-types";

const root = resolve(__dirname, "../../../../evals/work-stack/S033");
type Case = { id: string; input: LoopbackCaseInput & Input; fixtureRefs: string[] };
const readJson = (filename: string) => JSON.parse(readFileSync(resolve(root, filename), "utf8")) as unknown;
const cases = readFileSync(resolve(root, "cases.jsonl"), "utf8").trim().split("\n").map(line => JSON.parse(line) as Case);
const { toolsUnderTest } = readJson("suite.json") as { toolsUnderTest: string[] };
function setup(id: string) {
  const entry = structuredClone(cases.find(row => row.id === id)!);
  const fixture = mergeFixtures(entry.fixtureRefs.map(ref => readJson(`fixtures/${ref}`)));
  return { input: entry.input, fixture, tools: new FixtureToolbox(fixture, toolsUnderTest) };
}
it("accepts the authorized S031 output shape and returns renewal conflicts without altering forecast amounts", async () => {
  const { input, fixture, tools } = setup("E6");
  const stage = await s031ForecastLoopback.run({
    question: "Build the scoped forecast draft.",
    mode: "rollup", scope: { kind: "self" }, period: { fiscalYear: 2026, ...input.period }, amountField: "ARR", currency: "USD",
    categorySource: "native-field",
    opportunities: [{ opportunityId: "O7", ownerId: "rep-self", accountId: "acct-G", sourceRecordRef: "deal-O7",
      stage: "Review", amount: 100000, currency: "USD", closeDate: "2026-08-15", status: "open", forecastCategory: "Commit" }],
  }, new FixtureToolbox(mergeFixtures([{ asOf: "2026-06-01" }]), []));
  input.forecastDraftRef!.deals = stage.deals as NonNullable<Input["forecastDraftRef"]>["deals"];
  fixture.renewalRadar!.forecasts![0]!.deals = structuredClone(input.forecastDraftRef!.deals);
  const output = await s033RenewalRadarLoopback.run(input, tools);
  expect(output).toMatchObject({ forecastOverlay: { commitConflicts: [{ opportunityId: "O7", contractId: "G", s031Category: "commit" }] } });
  expect(output.numbers).toBeUndefined();
  expect(stage.numbers).toMatchObject({ commit: { amount: 100000 } });
});

it("rejects a renewal link to a different customer", async () => {
  const { input, fixture, tools } = setup("E2");
  const unauthorized = fixture.renewalRadar!.links![0]!;
  unauthorized.accountId = "acct-private";
  const output = await s033RenewalRadarLoopback.run(input, tools);
  expect(output.hygiene).not.toContainEqual({ contractId: "D", flag: "renewal-close-after-end" });
  expect(JSON.stringify(output)).not.toContain("acct-private");
});

it("requires authenticated CRM stage evidence before escalating an overdue action", async () => {
  const { input, fixture, tools } = setup("E2");
  const contract = fixture.renewalRadar!.records!.find(item => item.contractId === "D")!;
  contract.endDate = "2026-06-05";
  const output = await s033RenewalRadarLoopback.run(input, tools);
  expect(output.renewals).toContainEqual(expect.objectContaining({
    contractId: "D", verdict: "at-risk", verdictTriggers: ["action-deadline-passed"],
    nextAction: expect.objectContaining({ dueBy: "2026-06-01" }),
  }));
  fixture.renewalRadar!.links = [];
  const unverified = await s033RenewalRadarLoopback.run(input, tools);
  expect(unverified.renewals).toContainEqual(expect.objectContaining({ contractId: "D", verdict: "insufficient-evidence" }));
});
