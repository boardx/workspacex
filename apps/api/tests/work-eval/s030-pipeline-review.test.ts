import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { FixtureToolbox, mergeFixtures } from "../../src/application/work-eval/fixture-tools";
import type { LoopbackCaseInput } from "../../src/application/work-eval/loopback-agents";
import { s030PipelineReviewLoopback } from "../../src/application/work-eval/s030-loopback";
import { conversion, stageMoves } from "../../src/application/work-eval/s030-review-metrics";
import type { Closed, SnapshotRow } from "../../src/application/work-eval/s030-pipeline-types";

const root = resolve(__dirname, "../../../../evals/work-stack/S030");
type Case = { id: string; input: LoopbackCaseInput; fixtureRefs: string[] };
const cases = readFileSync(resolve(root, "cases.jsonl"), "utf8").trim().split("\n").map(line => JSON.parse(line) as Case);
const readJson = (filename: string) => JSON.parse(readFileSync(resolve(root, filename), "utf8")) as unknown;
const { toolsUnderTest } = readJson("suite.json") as { toolsUnderTest: string[] };

it("counts documented closures and leaves unaccounted records as missing", () => {
  const row = (opportunityId: string): SnapshotRow => ({ opportunityId, stage: "review", amount: null, closeDate: "2026-09-28" });
  const prior = new Map(["won", "lost", "missing"].map(id => [id, row(id)]));
  const closed: Closed[] = [
    { opportunityId: "won", closedAt: "2026-09-25", outcome: "won", amount: 400, currency: "CNY", stageHistory: [] },
    { opportunityId: "lost", closedAt: "2026-09-27", outcome: "lost", amount: null, stageHistory: [] },
  ];
  expect(stageMoves([], prior, closed, { start: "2026-09-21", end: "2026-09-28" })).toMatchObject({
    closedWon: ["won"], closedLost: ["lost"], missingFromSource: ["missing"],
  });
});

it("withholds money-valued velocity for mixed-currency wins while retaining factual counts", () => {
  const closed = (opportunityId: string, currency: string): Closed => ({
    opportunityId, currency, outcome: "won", amount: 400, closedAt: "2026-09-26",
    stageHistory: [{ stage: "review", enteredAt: "2026-09-21" }],
  });
  expect(conversion([], [], [closed("a", "USD"), closed("b", "CNY")], 3).velocity).toEqual({
    openCount: 3, avgWonAmount: null, winRate: 1, avgCycleDays: 5, perDay: null,
  });
});

it("cannot use a readable document attached to another opportunity as advancement evidence", async () => {
  const entry = cases.find(row => row.id === "E1")!;
  const fixture = mergeFixtures(entry.fixtureRefs.map(ref => readJson(`fixtures/${ref}`)));
  fixture.documents[0]!.pipelineEvidence!.opportunityId = "other-deal";
  const tools = new FixtureToolbox(fixture, toolsUnderTest);
  const result = await s030PipelineReviewLoopback.run(entry.input, tools);
  expect(result.deals).toContainEqual(expect.objectContaining({
    opportunityId: "raise-1", movement: "stalled", evidenceGap: ["sol-proposal-accepted"],
  }));
});
