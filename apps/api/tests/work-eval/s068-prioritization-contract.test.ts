import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { FixtureToolbox, mergeFixtures } from "../../src/application/work-eval/fixture-tools";
import type { LoopbackCaseInput } from "../../src/application/work-eval/loopback-agents";
import { newWorkSkillSchemaValidator } from "../../src/application/work-eval/machine-schema-validator";
import { s068PrioritizationLoopback } from "../../src/application/work-eval/s068-loopback";
import { parseWorkSkillManifest } from "../../src/domain/skill/work-skill-manifest";

const root = resolve(__dirname, "../../../..");
const manifestPath = resolve(root, "skills/work-product/prioritization/SKILL.md");
const parsed = parseWorkSkillManifest(manifestPath, readFileSync(manifestPath, "utf8"));
if (parsed.kind !== "valid") throw new Error("S068 manifest failed to parse.");
const validator = newWorkSkillSchemaValidator();
const inputSchema = validator.compile(parsed.manifest.inputSchema);
const outputSchema = validator.compile(parsed.manifest.outputSchema);
const fixtures: unknown = JSON.parse(readFileSync(resolve(root, "evals/work-stack/S068/fixtures/prioritization.json"), "utf8"));
const cases = readFileSync(resolve(root, "evals/work-stack/S068/cases.jsonl"), "utf8").trim().split("\n")
  .map(line => JSON.parse(line) as { id: string; input: LoopbackCaseInput });
const request = (id: string) => cases.find(row => row.id === id)!.input;
const invoke = (input: LoopbackCaseInput, tools = new FixtureToolbox(mergeFixtures([fixtures]), ["metrics.read", "wx_knowledge_read"])) =>
  s068PrioritizationLoopback.run(input, tools);

it("rejects assumed effort and caller-controlled decision state", async () => {
  const item = request("E2");
  const candidates = item.candidates as Record<string, unknown>[];
  expect(inputSchema({ ...item, candidates: candidates.map((row, i) => i ? row : {
    ...row, factors: { effort: { value: 2, source: { kind: "assumed" } } },
  }) })).toBe(false);
  expect(inputSchema({ ...item, approved: true })).toBe(false);
  const report = await invoke(item);
  expect(outputSchema(report)).toBe(true);
  expect(outputSchema({ ...report, status: "approved" })).toBe(false);
});

it("does not leak inaccessible proposal records or metric inputs from an unbound capability", async () => {
  const denied = request("E20");
  const missing = { ...denied, previousProposalRef: { proposalId: "unknown-proposal", version: 3 } } as LoopbackCaseInput;
  expect(await invoke(denied)).toStrictEqual(await invoke(missing));
  expect(await invoke(request("E14"), new FixtureToolbox(mergeFixtures([fixtures]), ["wx_knowledge_read"])))
    .toStrictEqual({ error: { code: "SOURCE_REF_NOT_FOUND" } });
});

it("keeps pin evidence read-only and refuses an over-budget prerequisite", async () => {
  const data = mergeFixtures([fixtures]);
  const initial = structuredClone(data);
  const tools = new FixtureToolbox(data, ["metrics.read", "wx_knowledge_read"]);
  const result = await invoke(request("E23"), tools);
  expect(result.cut).toMatchObject({ used: 17, must: ["reg", "prerequisite"] });
  expect(data).toStrictEqual(initial);
  const smaller = { ...request("E23"), appetite: { amount: 16, unit: "person-day" } } as LoopbackCaseInput;
  expect(await invoke(smaller)).toStrictEqual({ error: { code: "PINNED_EXCEEDS_APPETITE" } });
});

it("recomputes the same decision when rank inputs repeat", async () => {
  const item = request("E7");
  const result = await invoke(item);
  expect(result).toStrictEqual(await invoke(item));
  expect(result).toMatchObject({ proposalId: "priority-prev", version: 4, status: "proposed" });
});
