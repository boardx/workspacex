import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { FixtureToolbox, mergeFixtures } from "../../src/application/work-eval/fixture-tools";
import type { LoopbackCaseInput } from "../../src/application/work-eval/loopback-agents";
import { s029OpportunityUpdateLoopback } from "../../src/application/work-eval/s029-loopback";
import { stageExitChecks } from "../../src/application/work-eval/s029-opportunity-policy";
import type { ChangeSet, VerifyInput } from "../../src/application/work-eval/s029-opportunity-types";

const root = resolve(__dirname, "../../../../evals/work-stack/S029");
type Case = { id: string; input: LoopbackCaseInput; fixtureRefs: string[] };
const readJson = (path: string) => JSON.parse(readFileSync(resolve(root, path), "utf8")) as unknown;
const cases = readFileSync(resolve(root, "cases.jsonl"), "utf8").trim().split("\n").map(line => JSON.parse(line) as Case);
const { toolsUnderTest } = readJson("suite.json") as { toolsUnderTest: string[] };
function setup(id: string) {
  const entry = cases.find(row => row.id === id)!;
  const fixture = mergeFixtures(entry.fixtureRefs.map(ref => readJson(`fixtures/${ref}`)));
  return { input: entry.input, fixture, tools: new FixtureToolbox(fixture, toolsUnderTest) };
}

it("binds a generated plan to the stored receipt and leaves concurrent edits untouched", async () => {
  const planned = setup("E1");
  const changeSet = await s029OpportunityUpdateLoopback.run(planned.input, planned.tools) as unknown as ChangeSet;
  const readback = setup("E1b");
  readback.fixture.opportunityUpdate!.archives = [changeSet];
  const result = await s029OpportunityUpdateLoopback.run(readback.input, readback.tools);
  expect(result).toMatchObject({ changeSetId: changeSet.changeSetId, changedFields: [], perField: [
    { field: "closeDate", requested: "2026-11-30", result: "precondition-failed" },
  ] });
  expect(readback.tools.trace.toolCalls.every(call => call.kind === "read")).toBe(true);
  expect(readback.fixture.opportunityUpdate?.crm?.records[0]?.fields.closeDate).toBe("2026-10-31");
});

it("invalidates approval when only the target currency changes", async () => {
  const planned = setup("E14");
  const approved = await s029OpportunityUpdateLoopback.run(planned.input, planned.tools) as unknown as ChangeSet;
  const modified = structuredClone(approved);
  modified.fields[0]!.currency = "EUR";
  const later = setup("E1b");
  later.fixture.opportunityUpdate!.archives = [modified];
  const verify: VerifyInput = { changeSetId: approved.changeSetId, changeSetDigest: approved.changeSetDigest,
    effectReceipt: { receiptId: "receipt-fixture", perField: [] } };
  const result = await s029OpportunityUpdateLoopback.run({ question: "Verify the currency change", phase: "verify", verify }, later.tools);
  expect(result).toMatchObject({ error: { code: "OPP_UPDATE_DIGEST_MISMATCH" } });
  expect(later.tools.trace.toolCalls.map(call => call.name)).toEqual(["crm.changeset.read"]);
});

it("distinguishes disproven stage exit criteria from missing evidence", () => {
  const schema = { fields: [], stageOrder: ["Needs", "Proposal"], stageExitCriteria: { Needs: ["budget", "owner", "scope"] } };
  expect(stageExitChecks("Proposal", "Needs", schema, { budget: "not-met", scope: "verified" })).toEqual([
    { criterion: "budget", state: "not-met" }, { criterion: "owner", state: "not-evidenced" }, { criterion: "scope", state: "verified" },
  ]);
});
