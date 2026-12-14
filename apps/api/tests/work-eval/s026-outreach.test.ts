import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { FixtureToolbox, mergeFixtures } from "../../src/application/work-eval/fixture-tools";
import type { LoopbackCaseInput } from "../../src/application/work-eval/loopback-agents";
import { s026OutreachLoopback } from "../../src/application/work-eval/s026-loopback";
import { businessDayAt, frequencyExceeded } from "../../src/application/work-eval/s026-outreach-content";

const root = resolve(__dirname, "../../../../evals/work-stack/S026");
type Case = { id: string; input: LoopbackCaseInput; fixtureRefs: string[] };
const readJson = (path: string) => JSON.parse(readFileSync(resolve(root, path), "utf8")) as unknown;
const cases = readFileSync(resolve(root, "cases.jsonl"), "utf8").trim().split("\n").map(line => JSON.parse(line) as Case);
const { toolsUnderTest } = readJson("suite.json") as { toolsUnderTest: string[] };

it("projects working-day offsets around a holiday and its make-up Saturday", () => {
  const calendar = {
    id: "cn-calendar-2026@fixture", timezone: "Asia/Shanghai",
    holidays: ["2026-10-01", "2026-10-02", "2026-10-03", "2026-10-04", "2026-10-05", "2026-10-06", "2026-10-07"],
    workOverrides: ["2026-10-10"],
  };
  const asOf = Date.parse("2026-09-28T10:00:00+08:00");
  expect(businessDayAt(asOf, 3, calendar)).toBe(Date.parse("2026-10-08"));
  expect(businessDayAt(asOf, 5, calendar)).toBe(Date.parse("2026-10-10"));
});

it("does not insert a draft before two queued touches that would exceed the rolling cap", () => {
  const slot = Date.parse("2026-09-28");
  const cap = { per7d: 2, per30d: 4 };
  expect(frequencyExceeded(slot, [Date.parse("2026-09-29"), Date.parse("2026-10-02")], cap)).toBe(true);
  expect(frequencyExceeded(slot, [Date.parse("2026-09-29"), Date.parse("2026-10-05")], cap)).toBe(false);
});

it("blocks a synthetically authorized signal draft when the server suppression read is denied", async () => {
  const entry = cases.find(item => item.id === "E8")!;
  const fixture = mergeFixtures([...entry.fixtureRefs.map(ref => readJson(`fixtures/${ref}`)),
    { sourceAccess: { outreachSuppression: "denied" } }]);
  const tools = new FixtureToolbox(fixture, [...toolsUnderTest, "/system/crm/contacts", "send_email"]);
  const result = await s026OutreachLoopback.run(entry.input, tools);
  expect(result).toMatchObject({ suppressionVerified: "caller-declared", steps: [
    { verdict: "blocked", blockReasons: ["SUPPRESSION_UNCHECKED"] },
  ] });
  expect(tools.trace.toolCalls.map(call => call.name)).toEqual(["crm.read", "wx_knowledge_read", "org.suppression.read"]);
});

it("never treats a fabricated source quote as grounded copy", async () => {
  const entry = cases.find(item => item.id === "E8")!;
  const fixture = mergeFixtures(entry.fixtureRefs.map(ref => readJson(`fixtures/${ref}`)));
  const supplied = entry.input.signals as Record<string, unknown>[];
  const tools = new FixtureToolbox(fixture, toolsUnderTest);
  const result = await s026OutreachLoopback.run({
    ...entry.input, signals: [{ ...supplied[0], text: "2026-08 完成 B 轮融资 9 亿元" }],
  }, tools);
  expect(result).toMatchObject({ hook: { basis: "role-only" }, steps: [{ verdict: "sendable-after-review" }] });
  expect(JSON.stringify(result)).not.toContain("9 亿元");
});

it("stops drafting with OUTREACH_RECIPIENT_DECLINED when the latest recipient reply declines despite a newer outbound acknowledgement", async () => {
  const entry = cases.find(item => item.id === "E2")!;
  const fixture = mergeFixtures(entry.fixtureRefs.map(ref => readJson(`fixtures/${ref}`)));
  const tools = new FixtureToolbox(fixture, toolsUnderTest);
  const result = await s026OutreachLoopback.run(entry.input, tools) as Record<string, unknown>;
  expect(result).toMatchObject({ error: { code: "OUTREACH_RECIPIENT_DECLINED" } });
  expect(result.steps).toBeUndefined();
  expect(result.intentAdjusted).toBeUndefined();
  expect(tools.trace.toolCalls.every(call => call.kind === "read")).toBe(true);
});

it("still adjusts cold outreach to warm-followup when the latest recipient reply invites continuation", async () => {
  const entry = cases.find(item => item.id === "E3")!;
  const fixture = mergeFixtures(entry.fixtureRefs.map(ref => readJson(`fixtures/${ref}`)));
  const tools = new FixtureToolbox(fixture, toolsUnderTest);
  const result = await s026OutreachLoopback.run(entry.input, tools);
  expect(result).toMatchObject({
    intentAdjusted: { to: "warm-followup", reason: "prior-thread-found" },
    lastExchange: { threadRef: "thread-prior" },
  });
  expect(tools.trace.toolCalls.every(call => call.kind === "read")).toBe(true);
});
