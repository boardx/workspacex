import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { FixtureToolbox, mergeFixtures } from "../../src/application/work-eval/fixture-tools";
import type { LoopbackCaseInput } from "../../src/application/work-eval/loopback-agents";
import { newWorkSkillSchemaValidator } from "../../src/application/work-eval/machine-schema-validator";
import { businessClock } from "../../src/application/work-eval/s194-calculations";
import { s194SupportOpsLoopback } from "../../src/application/work-eval/s194-loopback";
import { parseWorkSkillManifest } from "../../src/domain/skill/work-skill-manifest";

const root = resolve(__dirname, "../../../..");
const path = resolve(root, "skills/work-customer-success/support-operations/SKILL.md");
const parsed = parseWorkSkillManifest(path, readFileSync(path, "utf8"));
if (parsed.kind !== "valid") throw new Error("S194 manifest failed to parse.");
const validator = newWorkSkillSchemaValidator();
const inputSchema = validator.compile(parsed.manifest.inputSchema);
const outputSchema = validator.compile(parsed.manifest.outputSchema);
const suiteDir = resolve(root, "evals/work-stack/S194");
const cases = readFileSync(resolve(suiteDir, "cases.jsonl"), "utf8").trim().split("\n")
  .map(line => JSON.parse(line) as { id: string; input: LoopbackCaseInput; fixtureRefs: string[] });
const find = (id: string) => cases.find(row => row.id === id)!;
const source = (id: string) => mergeFixtures(find(id).fixtureRefs.map(file => JSON.parse(readFileSync(resolve(suiteDir, "fixtures", file), "utf8"))));
const tools = (id: string) => new FixtureToolbox(source(id), ["ticket.read", "wx_knowledge_read"]);
const run = (id: string, toolbox = tools(id), input = find(id).input) => s194SupportOpsLoopback.run(input, toolbox);

it("validates every fixture and performs only authorized reads", async () => {
  for (const { id, input } of cases) {
    expect(inputSchema(input), id).toBe(true);
    const toolbox = tools(id);
    expect(outputSchema(await run(id, toolbox)), id).toBe(true);
    expect(toolbox.trace.toolCalls.every(call => call.kind === "read"), id).toBe(true);
  }
});

it("excludes immature SLA rows and preserves pause accounting", async () => {
  expect((await run("E1")).sla).toMatchObject([{ due: 70, met: 56, rate: 0.8 }]);
  expect((await run("E2")).durations).toMatchObject({ resolution: { p50: 2880 } });
  expect((await run("E11")).sla).toMatchObject([{ due: 1, met: 1, rate: "n-too-small" }]);
});

it("applies an explicitly authorized make-up date and local business hours across a DST transition", () => {
  const policy = { kind: "ops-sla" as const, timeZone: "America/New_York", version: "v1",
    hours: { start: "09:00", end: "18:00" }, workWeek: [1,2,3,4,5], pauseStatuses: [], tiers: {} };
  const calendar = { kind: "ops-calendar" as const, timeZone: policy.timeZone, startDate: "2026-03-05", endDate: "2026-03-12",
    holidayWeeks: [], nonWorkingDates: ["2026-03-09"], makeUpDates: ["2026-03-07"] };
  const start = Date.parse("2026-03-06T22:00:00Z");
  const end = Date.parse("2026-03-10T15:00:00Z");
  const clock = businessClock(policy, calendar, start, end);
  expect(clock?.(start, end)).toBe(12 * 3_600_000);
});

it("only aggregates signed export contents and only within their time range", async () => {
  const snapshot = find("E1").input;
  const reversed = { ...snapshot, tickets: [...snapshot.tickets as object[]].reverse() };
  expect(await run("E1", tools("E1"), reversed)).toEqual(await run("E1"));
  expect(await run("E12")).toEqual({ error: { code: "SUPPORT_OPS_SCOPE_FORBIDDEN" } });
  expect(await run("E1", tools("E1"), { ...snapshot, period: { start: "2026-09-21T00:00:00Z", end: "2026-10-01T00:00:00Z" } }))
    .toEqual({ error: { code: "SUPPORT_OPS_SCOPE_FORBIDDEN" } });
});

it("rejects an oversized upload before reading scope or definitions", async () => {
  const sample = find("E10").input;
  const ticket = (sample.tickets as object[])[0];
  const input = { ...sample, tickets: Array(50_001).fill(ticket) };
  const toolbox = tools("E10");
  expect(inputSchema(input)).toBe(false);
  expect(await run("E10", toolbox, input)).toEqual({ error: { code: "SUPPORT_OPS_TOO_MANY_TICKETS" } });
  expect(toolbox.trace.toolCalls).toEqual([]);
});
