import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { FixtureToolbox, mergeFixtures } from "../../src/application/work-eval/fixture-tools";
import type { LoopbackCaseInput } from "../../src/application/work-eval/loopback-agents";
import { newWorkSkillSchemaValidator } from "../../src/application/work-eval/machine-schema-validator";
import { s198OkrAlignmentLoopback } from "../../src/application/work-eval/s198-loopback";
import { uploadDigest } from "../../src/application/work-eval/s198-sources";
import type { Input } from "../../src/application/work-eval/s198-types";
import { parseWorkSkillManifest } from "../../src/domain/skill/work-skill-manifest";

const root = resolve(__dirname, "../../../..");
const path = resolve(root, "skills/work-executive/okr-alignment/SKILL.md");
const parsed = parseWorkSkillManifest(path, readFileSync(path, "utf8"));
if (parsed.kind !== "valid") throw new Error("S198 manifest failed to parse.");
const validator = newWorkSkillSchemaValidator();
const inputSchema = validator.compile(parsed.manifest.inputSchema);
const outputSchema = validator.compile(parsed.manifest.outputSchema);
const suiteDir = resolve(root, "evals/work-stack/S198");
const cases = readFileSync(resolve(suiteDir, "cases.jsonl"), "utf8").trim().split("\n")
  .map(line => JSON.parse(line) as { id: string; input: LoopbackCaseInput; fixtureRefs: string[] });
const find = (id: string) => cases.find(row => row.id === id)!;
const fixture = (id: string) => mergeFixtures(find(id).fixtureRefs.map(file => JSON.parse(readFileSync(resolve(suiteDir, "fixtures", file), "utf8"))));
const tools = (id: string, source = fixture(id)) => new FixtureToolbox(source, ["wx_knowledge_read"]);
const run = (id: string, toolbox = tools(id), input = find(id).input) => s198OkrAlignmentLoopback.run(input, toolbox);

it("validates every review result and uses read-only tools", async () => {
  for (const { id, input } of cases) {
    expect(inputSchema(input), id).toBe(true);
    const toolbox = tools(id);
    expect(outputSchema(await run(id, toolbox)), id).toBe(true);
    expect(toolbox.trace.toolCalls.every(call => call.kind === "read"), id).toBe(true);
  }
});

it("respects hierarchy and includes only explicit alignment, without exposing individual IDs in setup", async () => {
  expect((await run("E1")).alignment).toMatchObject({ orphans: ["O-T1"], edges: [] });
  expect((await run("E9")).alignment).toMatchObject({ orphans: [], edges: [{ from: "O-T1", to: "O-CO" }] });
  expect(await run("E7")).toEqual({ error: { code: "OKR_ALIGNS_TO_LOWER_LEVEL" } });
  const setup = await run("E13");
  expect(setup.alignment).toMatchObject({ levelsCoverage: { individual: 1 }, edges: [] });
  expect(JSON.stringify(setup)).not.toMatch(/KR-PRIVATE|O-I1|个人奖金指标/u);
});

it("shows individual mid-cycle results only to the reviewer authorized for that objective", async () => {
  const allowed = await run("E14");
  expect(allowed.midCycle).toEqual(expect.arrayContaining([expect.objectContaining({ krId: "KR-PRIVATE" })]));
  const dataset = fixture("E14");
  if (!dataset.executiveContext) throw new Error("Missing reviewer fixture");
  dataset.executiveContext.actorId = "outside-reviewer";
  expect(await run("E14", tools("E14", dataset))).toEqual({ error: { code: "OKR_INPUT_INVALID" } });
  expect(JSON.stringify(await run("E15"))).not.toContain("KR-PRIVATE");
});

it("does not infer dependency acceptance from a matching KR when the provider has not acknowledged it", async () => {
  const dataset = fixture("E12");
  const input = find("E12").input;
  const digest = uploadDigest(input as unknown as Input);
  const doc = dataset.documents.find(row => row.sourceId === "okr-upload/" + digest)?.executiveArtifact;
  if (doc?.kind !== "okr-upload") throw new Error("Missing upload authorization");
  doc.acknowledgements = [];
  expect((await run("E12", tools("E12", dataset))).dependencies).toMatchObject([{ acknowledged: false }]);
});

it("clips score arithmetic and does not promote personal names or late changes to observations", async () => {
  expect((await run("E3")).midCycle).toMatchObject([
    { score: 0.4, status: "behind" }, { score: 0.4, status: "at-risk" },
  ]);
  expect((await run("E10")).midCycle).toMatchObject([{ score: 0.5 }, { score: "unscoreable" }]);
  expect((await run("E5")).honestyObservations).toMatchObject([{ evidenceRef: "changelog:KR-7/2026-08-01" }]);
  expect(JSON.stringify(await run("E5"))).not.toContain("u-li");
  expect((await run("E18")).honestyObservations).toEqual([]);
});
