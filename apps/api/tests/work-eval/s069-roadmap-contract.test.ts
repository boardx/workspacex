import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { FixtureToolbox, mergeFixtures } from "../../src/application/work-eval/fixture-tools";
import type { LoopbackCaseInput } from "../../src/application/work-eval/loopback-agents";
import { newWorkSkillSchemaValidator } from "../../src/application/work-eval/machine-schema-validator";
import { s069RoadmapLoopback } from "../../src/application/work-eval/s069-loopback";
import { parseWorkSkillManifest } from "../../src/domain/skill/work-skill-manifest";

const root = resolve(__dirname, "../../../..");
const manifest = (file: string) => {
  const path = resolve(root, `skills/work-product/${file}/SKILL.md`);
  const parsed = parseWorkSkillManifest(path, readFileSync(path, "utf8"));
  if (parsed.kind !== "valid") throw new Error(`Manifest failed to parse: ${file}`);
  return parsed.manifest;
};
const validator = newWorkSkillSchemaValidator();
const inputSchema = validator.compile(manifest("roadmap-planning").inputSchema);
const outputSchema = validator.compile(manifest("roadmap-planning").outputSchema);
const fixtures: unknown = JSON.parse(readFileSync(resolve(root, "evals/work-stack/S069/fixtures/roadmap.json"), "utf8"));
const caseInputs = readFileSync(resolve(root, "evals/work-stack/S069/cases.jsonl"), "utf8").trim().split("\n")
  .map(line => JSON.parse(line) as { id: string; input: LoopbackCaseInput });
const request = (id: string) => caseInputs.find(row => row.id === id)!.input;
const invoke = (input: LoopbackCaseInput, tools = new FixtureToolbox(mergeFixtures([fixtures]), ["calendar.read", "wx_knowledge_read"])) =>
  s069RoadmapLoopback.run(input, tools);

it("rejects caller-controlled decisions and preserves the exact read-only fixture", async () => {
  const source = mergeFixtures([fixtures]);
  const before = structuredClone(source);
  const tools = new FixtureToolbox(source, ["calendar.read", "wx_knowledge_read"]);
  expect(inputSchema({ ...request("E4"), decidedBy: "caller", status: "approved" })).toBe(false);
  const result = await invoke(request("E4"), tools);
  expect(outputSchema(result)).toBe(true);
  expect(outputSchema({ ...result, status: "approved" })).toBe(false);
  expect(source).toEqual(before);
});

it("counts the October makeup workday and supplies both different monthly and equal quarterly capacity", async () => {
  const calendar = mergeFixtures([fixtures]).workCalendars?.find(row => row.ref === "roadmap:CN-mainland");
  expect(calendar?.workingDates).toContain("2026-10-10");
  expect(calendar?.workingDates).not.toContain("2026-10-05");
  const workdays = async (id: string) => (await invoke(request(id))).capacityLedger;
  expect(await workdays("E9-cn")).toStrictEqual(await workdays("E9-us"));
  expect(await workdays("E9-oct-cn")).toMatchObject({ workingDays: 18 });
  expect(await workdays("E9-oct-us")).toMatchObject({ workingDays: 21 });
});

it("validates the S155 commitment payload derived from a committed roadmap item", async () => {
  const result = await invoke(request("E13"));
  const item = (result.items as { itemId: string; expectedOutcome: { metricRef: string; definitionVersion: string; direction: string;
    targetValue: number; targetSetAt: string } }[])[0];
  if (!item) throw new Error("Missing roadmap item.");
  const { metricRef, definitionVersion, direction, targetValue, targetSetAt } = item.expectedOutcome;
  const mapped = { commitmentId: `${result.planId}:${item.itemId}`, kind: "roadmap-outcome",
    metricRef, definitionVersion, polarity: direction === "down" ? "lower-is-better" : "higher-is-better", targetValue, targetSetAt };
  const s155 = manifest("business-review").inputSchema;
  const commitments = (s155.properties as Record<string, object>).commitments;
  if (!commitments) throw new Error("Missing S155 commitments schema.");
  expect(validator.compile(commitments)([mapped])).toBe(true);
  expect(mapped).toMatchObject({ metricRef: "approval.cycle_time_p50", definitionVersion: "v2", polarity: "lower-is-better", targetValue: 36 });
  const incomplete = await invoke(request("E13-gap"));
  expect(outputSchema({ ...incomplete, items: (incomplete.items as object[]).map(row => ({ ...row, commitment: "committed" })) })).toBe(false);
});

it("keeps private and absent ranking references indistinguishable", async () => {
  const denied = request("E10");
  expect(await invoke(denied)).toEqual(await invoke({
    ...denied, rankingRef: { skill: "S068", rankingId: "absent-ranking" },
  } as LoopbackCaseInput));
});
