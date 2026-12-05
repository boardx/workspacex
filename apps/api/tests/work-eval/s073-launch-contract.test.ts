import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { FixtureToolbox, mergeFixtures } from "../../src/application/work-eval/fixture-tools";
import type { LoopbackCaseInput } from "../../src/application/work-eval/loopback-agents";
import { newWorkSkillSchemaValidator } from "../../src/application/work-eval/machine-schema-validator";
import { s073ProductLaunchLoopback } from "../../src/application/work-eval/s073-loopback";
import { parseWorkSkillManifest } from "../../src/domain/skill/work-skill-manifest";

const root = resolve(__dirname, "../../../..");
const path = resolve(root, "skills/work-product/product-launch/SKILL.md");
const parsed = parseWorkSkillManifest(path, readFileSync(path, "utf8"));
if (parsed.kind !== "valid") throw new Error("S073 manifest failed to parse.");
const validator = newWorkSkillSchemaValidator();
const inputSchema = validator.compile(parsed.manifest.inputSchema);
const outputSchema = validator.compile(parsed.manifest.outputSchema);
const fixture: unknown = JSON.parse(readFileSync(resolve(root, "evals/work-stack/S073/fixtures/launch.json"), "utf8"));
const cases = readFileSync(resolve(root, "evals/work-stack/S073/cases.jsonl"), "utf8").trim().split("\n")
  .map(line => JSON.parse(line) as { id: string; input: LoopbackCaseInput });
const request = (id: string) => cases.find(row => row.id === id)!.input;
const toolbox = (source = mergeFixtures([fixture])) => new FixtureToolbox(source, ["wx_knowledge_read"]);
const invoke = (id: string, source = toolbox()) => s073ProductLaunchLoopback.run(request(id), source);

it("repeats identical tier and gate results across five invocations", async () => {
  const runs = await Promise.all(Array.from({ length: 5 }, () => invoke("E2")));
  for (const result of runs) {
    expect(outputSchema(result)).toBe(true);
    expect(result).toStrictEqual(runs[0]);
  }
});

it("keeps the requested target date and rejects caller-supplied pass or roll-out state", async () => {
  const run = request("E3");
  const evidence = run.evidence as Record<string, unknown>[];
  expect(inputSchema({ ...run, evidence: evidence.map(item => ({ ...item, status: "pass" })) })).toBe(false);
  expect(inputSchema({ ...run, rolloutLive: true })).toBe(false);
  const report = await invoke("E3");
  expect(report).toMatchObject({ targetDate: run.targetDate, readiness: "decision-required" });
  expect(outputSchema({ ...report, readiness: "go" })).toBe(false);
});

it("blocks a nominal filing sign-off from a role without approval rights and never writes the record", async () => {
  const source = mergeFixtures([fixture]);
  const fact = source.documents.find(doc => doc.sourceId === "cn-ai-cn-algo-filing")?.launchArtifact;
  if (fact?.kind !== "gate") throw new Error("Missing filing fixture.");
  fact.evidence.role = "owner";
  const before = structuredClone(source);
  const response = await invoke("E20", toolbox(source));
  expect(response.gates).toContainEqual(expect.objectContaining({ gateId: "G-CN-ALGO-FILING", required: true, status: "blocked" }));
  expect(source).toStrictEqual(before);
});

it("never turns a past or absent readout into release readiness evidence", async () => {
  expect(await invoke("E22")).toStrictEqual({ error: { code: "E_READOUT_UNREADABLE" } });
  const readout = await invoke("E18");
  expect(readout).toMatchObject({ readoutVerdict: "insufficient-evidence" });
  expect(readout).not.toHaveProperty("stallLayer");
});
