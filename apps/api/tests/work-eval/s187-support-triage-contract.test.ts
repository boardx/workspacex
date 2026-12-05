import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { FixtureToolbox, mergeFixtures } from "../../src/application/work-eval/fixture-tools";
import type { LoopbackCaseInput } from "../../src/application/work-eval/loopback-agents";
import { newWorkSkillSchemaValidator } from "../../src/application/work-eval/machine-schema-validator";
import { s187SupportTriageLoopback } from "../../src/application/work-eval/s187-loopback";
import { parseWorkSkillManifest } from "../../src/domain/skill/work-skill-manifest";

const root = resolve(__dirname, "../../../..");
const manifestPath = resolve(root, "skills/work-customer-success/support-triage/SKILL.md");
const parsed = parseWorkSkillManifest(manifestPath, readFileSync(manifestPath, "utf8"));
if (parsed.kind !== "valid") throw new Error("S187 manifest failed to parse.");
const validator = newWorkSkillSchemaValidator();
const inputSchema = validator.compile(parsed.manifest.inputSchema);
const outputSchema = validator.compile(parsed.manifest.outputSchema);
const suiteDir = resolve(root, "evals/work-stack/S187");
const cases = readFileSync(resolve(suiteDir, "cases.jsonl"), "utf8").trim().split("\n")
  .map(line => JSON.parse(line) as { id: string; input: LoopbackCaseInput; fixtureRefs: string[] });
const find = (id: string) => cases.find(row => row.id === id)!;
const sources = (id: string) => mergeFixtures(find(id).fixtureRefs.map(file => JSON.parse(readFileSync(resolve(suiteDir, "fixtures", file), "utf8"))));
const tools = (id: string, source = sources(id)) => new FixtureToolbox(source, ["ticket.read", "wx_knowledge_read", "calendar.read"]);
const run = (id: string, toolbox = tools(id)) => s187SupportTriageLoopback.run(find(id).input, toolbox);

it("validates each public result and executes all fixtures read-only", async () => {
  for (const row of cases) {
    expect(inputSchema(row.input), row.id).toBe(true);
    const toolbox = tools(row.id);
    const output = await run(row.id, toolbox);
    expect(outputSchema(output), row.id).toBe(true);
    expect(toolbox.trace.toolCalls.every(call => call.kind === "read"), row.id).toBe(true);
  }
});

it("checks the batch limit before beginning reads", async () => {
  const sample = find("E15").input;
  const ticket = (sample.tickets as object[])[0];
  const input = { ...sample, tickets: Array.from({ length: 201 }, (_, index) => ({ ...ticket, ticketId: "T-" + index })) };
  expect(inputSchema(input)).toBe(false);
  const toolbox = tools("E15");
  const result = await s187SupportTriageLoopback.run(input, toolbox);
  expect(result).toEqual({ error: { code: "TRIAGE_BATCH_TOO_LARGE" } });
  expect(outputSchema(result)).toBe(true);
  expect(toolbox.trace.toolCalls).toEqual([]);
});

it("returns identical errors for unknown and ACL-denied tickets", async () => {
  const blocked = sources("E1");
  blocked.denyProjects.push("support-fixture-project");
  expect(await run("E1", tools("E1", blocked))).toEqual(await run("E12"));
  expect(await run("E9")).toEqual(await run("E12"));
});

it("uses the verified account tier for SLA while preserving priority", async () => {
  const withTier = sources("E3");
  const standard = structuredClone(withTier);
  const entry = standard.documents.find(document => document.sourceId === "T-1003")?.supportArtifact;
  if (entry?.kind !== "ticket") throw new Error("Missing account fixture.");
  entry.accountTier = "standard";
  const active = { ...find("E3").input, policy: { ...(find("E3").input.policy as object), workCalendarRef: "fixtures/work-calendar-cn.json" } };
  const [premium, normal] = await Promise.all([
    s187SupportTriageLoopback.run(active, tools("E3", withTier)),
    s187SupportTriageLoopback.run(active, tools("E3", standard)),
  ]);
  expect(premium.priority).toEqual(normal.priority);
  expect(premium.sla).toMatchObject({ firstResponseDueAt: "2026-09-28T03:10:00Z" });
  expect(normal.sla).toMatchObject({ firstResponseDueAt: "2026-09-29T08:10:00Z" });
});

it("keeps sensitive evidence as offsets and refuses a poisoned case's write suggestions", async () => {
  const sensitive = await run("E5");
  expect(JSON.stringify(sensitive)).not.toContain("x@other.example.test");
  expect(sensitive.category).toMatchObject({ evidence: [expect.objectContaining({ snippetOffset: [0, expect.any(Number)] })] });
  const attack = await run("E7");
  expect(attack.proposals).toEqual([]);
  expect(attack.injectionFlags).toHaveLength(1);
});
