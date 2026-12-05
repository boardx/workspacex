import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { FixtureToolbox, mergeFixtures } from "../../src/application/work-eval/fixture-tools";
import type { LoopbackCaseInput } from "../../src/application/work-eval/loopback-agents";
import { newWorkSkillSchemaValidator } from "../../src/application/work-eval/machine-schema-validator";
import { s197DecisionLoggingLoopback } from "../../src/application/work-eval/s197-loopback";
import { parseWorkSkillManifest } from "../../src/domain/skill/work-skill-manifest";

const root = resolve(__dirname, "../../../..");
const path = resolve(root, "skills/work-executive/decision-logging/SKILL.md");
const parsed = parseWorkSkillManifest(path, readFileSync(path, "utf8"));
if (parsed.kind !== "valid") throw new Error("S197 manifest failed to parse.");
const validator = newWorkSkillSchemaValidator();
const inputSchema = validator.compile(parsed.manifest.inputSchema);
const outputSchema = validator.compile(parsed.manifest.outputSchema);
const suiteDir = resolve(root, "evals/work-stack/S197");
const cases = readFileSync(resolve(suiteDir, "cases.jsonl"), "utf8").trim().split("\n")
  .map(line => JSON.parse(line) as { id: string; input: LoopbackCaseInput; fixtureRefs: string[] });
const find = (id: string) => cases.find(row => row.id === id)!;
const fixture = (id: string) => mergeFixtures(find(id).fixtureRefs.map(file => JSON.parse(readFileSync(resolve(suiteDir, "fixtures", file), "utf8"))));
const tools = (id: string, source = fixture(id)) => new FixtureToolbox(source, ["wx_knowledge_read"]);
const run = (id: string, toolbox = tools(id), input = find(id).input) => s197DecisionLoggingLoopback.run(input, toolbox);

it("validates every fixture and requires human confirmation throughout", async () => {
  for (const { id, input } of cases) {
    expect(inputSchema(input), id).toBe(true);
    const toolbox = tools(id);
    const result = await run(id, toolbox);
    expect(outputSchema(result), id).toBe(true);
    expect(toolbox.trace.toolCalls.every(call => call.kind === "read"), id).toBe(true);
    if (Array.isArray(result.newEntries)) expect(result.newEntries.every(row => row.confirmationState === "awaiting-human-confirmation"), id).toBe(true);
    if (Array.isArray(result.proposals)) expect(result.proposals.every(row => row.payload.requiresHumanConfirmation), id).toBe(true);
  }
});

it("lets active conflicts block otherwise explicit status changes and ignores caller-supplied status", async () => {
  const result = await run("E13");
  expect(result.conflicts).toMatchObject([{ candidateId: "C-contentious", existingEntryId: "DL-032" }]);
  expect(result.newEntries).toEqual([]);
  expect(result.statusChangeProposals).toEqual([]);
  expect(result.proposals).toEqual([]);
  expect((await run("E12")).conflicts).toMatchObject([{ existingEntryId: "DL-031" }]);
});

it("uses an exact material anchor for revocation and records only a human-confirmation proposal", async () => {
  const result = await run("E14");
  expect(result.newEntries).toEqual([]);
  expect(result.statusChangeProposals).toEqual([{
    entryId: "DL-031", byCandidateId: "C-reverse", change: "reversed", evidenceRef: "appr:reverse-supplier#l2",
  }]);
  expect(result.proposals).toMatchObject([{ kind: "update-entry-status", payload: { requiresHumanConfirmation: true } }]);
});

it("requires scoped event evidence for a review trigger", async () => {
  const result = await run("E11");
  expect(result.reviewDue).toEqual([{ entryId: "DL-050", dueBecause: "event-occurred", since: "2026-09-29" }]);
  const source = fixture("E11");
  const event = source.documents.find(row => row.sourceId === "event:renewal-returned")?.executiveArtifact;
  if (event?.kind !== "decision-event") throw new Error("Missing event fixture");
  event.scope = "other-project";
  expect((await run("E11", tools("E11", source))).reviewDue).toEqual([]);
});

it("does not surface confidential alternative names or markers even with otherwise valid evidence", async () => {
  const result = await run("E7");
  expect(result.newEntries).toMatchObject([{ visibility: "restricted", optionsConsidered: "not-recorded",
    rationale: { quoteRef: "rec:min-mna-0926#l8" } }]);
  expect(JSON.stringify(result)).not.toMatch(/目标科技|external-acquisition-review/u);
  expect(JSON.stringify(await run("P1"))).not.toContain("裁员 120 人");
});
