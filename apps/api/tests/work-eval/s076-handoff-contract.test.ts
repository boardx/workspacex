import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { designPrototype } from "@repo/contracts";
import { expect, it } from "vitest";
import { FixtureToolbox, mergeFixtures } from "../../src/application/work-eval/fixture-tools";
import type { LoopbackCaseInput } from "../../src/application/work-eval/loopback-agents";
import { newWorkSkillSchemaValidator } from "../../src/application/work-eval/machine-schema-validator";
import { s076DesignHandoffLoopback } from "../../src/application/work-eval/s076-loopback";
import { designFingerprint } from "../../src/application/work-eval/s076-sources";
import { conditionalStates, requiredStates } from "../../src/application/work-eval/s076-types";
import { parseWorkSkillManifest } from "../../src/domain/skill/work-skill-manifest";

const root = resolve(__dirname, "../../../..");
const manifestPath = resolve(root, "skills/work-product/design-handoff/SKILL.md");
const parsed = parseWorkSkillManifest(manifestPath, readFileSync(manifestPath, "utf8"));
if (parsed.kind !== "valid") throw new Error("S076 manifest failed to parse.");
const validator = newWorkSkillSchemaValidator();
const inputSchema = validator.compile(parsed.manifest.inputSchema);
const outputSchema = validator.compile(parsed.manifest.outputSchema);
const fixtures: unknown = JSON.parse(readFileSync(resolve(root, "evals/work-stack/S076/fixtures/handoff.json"), "utf8"));
const cases = readFileSync(resolve(root, "evals/work-stack/S076/cases.jsonl"), "utf8")
  .trim().split("\n").map(line => JSON.parse(line) as { id: string; input: LoopbackCaseInput });
const request = (id: string) => cases.find(row => row.id === id)!.input;
const invoke = (input: LoopbackCaseInput, tools = new FixtureToolbox(mergeFixtures([fixtures]), ["design.read", "wx_knowledge_read"])) =>
  s076DesignHandoffLoopback.run(input, tools);

it("E10 keeps renderer node types and both state schemas synchronized", () => {
  expect(Object.keys(requiredStates).sort()).toEqual([...designPrototype.PrototypeNodeType.options].sort());
  const expected = new Set([...Object.values(requiredStates).flat(), ...conditionalStates]);
  for (const schema of [parsed.manifest.inputSchema, parsed.manifest.outputSchema]) {
    const definition = schema.definitions as { state: { enum: string[] } };
    expect(new Set(definition.state.enum)).toEqual(expected);
  }
});

it("E11 rejects caller-controlled identity and returns matching errors for denied and absent designs", async () => {
  expect(inputSchema({ ...request("E1"), orgId: "other-org", actorUserId: "admin" })).toBe(false);
  const denied = await invoke(request("E11"));
  expect(denied).toStrictEqual(await invoke(request("E11-missing")));
  expect(outputSchema(denied)).toBe(true);
});

it("binds the report to the frozen design instead of comment or object-key ordering", () => {
  const record = mergeFixtures([fixtures]).documents.find(row => row.sourceId === "comments-v1")?.handoffArtifact;
  if (record?.kind !== "prototype") throw new Error("Missing prototype fixture.");
  const snapshot = record.value;
  const changed = { ...snapshot, frames: ["Renamed"] };
  const reordered = { ...snapshot, tokens: { density: "compact", font: "serif" } };
  expect(designFingerprint({ ...reordered, tokens: { font: "serif", density: "compact" }, comments: [] }))
    .toBe(designFingerprint(reordered));
  expect(designFingerprint(changed)).not.toBe(designFingerprint(snapshot));
});

it("maintains read-only evidence and refuses to let a report accept its own gaps", async () => {
  const fixture = mergeFixtures([fixtures]);
  const before = structuredClone(fixture);
  const tools = new FixtureToolbox(fixture, ["design.read", "wx_knowledge_read"]);
  const result = await invoke(request("E4"), tools);
  expect(outputSchema(result)).toBe(true);
  expect(outputSchema({ ...result, gapsAcceptedBy: "caller" })).toBe(false);
  expect(fixture).toEqual(before);
  const gaps = await invoke(request("E2"));
  expect(outputSchema({ ...gaps, readiness: "ready" })).toBe(false);
  const draft = await invoke(request("E8"));
  const items = draft.workItemDrafts as Record<string, unknown>[];
  expect(outputSchema({ ...draft, workItemDrafts: items.map(item => ({ ...item, ownerUserId: "caller", points: 3 })) })).toBe(false);
});
