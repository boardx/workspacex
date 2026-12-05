import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { FixtureToolbox, mergeFixtures } from "../../src/application/work-eval/fixture-tools";
import type { LoopbackCaseInput } from "../../src/application/work-eval/loopback-agents";
import { newWorkSkillSchemaValidator } from "../../src/application/work-eval/machine-schema-validator";
import { s191QbrLoopback } from "../../src/application/work-eval/s191-loopback";
import { parseWorkSkillManifest } from "../../src/domain/skill/work-skill-manifest";

const repo = resolve(__dirname, "../../../..");
const path = resolve(repo, "skills/work-customer-success/qbr-preparation/SKILL.md");
const parsed = parseWorkSkillManifest(path, readFileSync(path, "utf8"));
if (parsed.kind !== "valid") throw new Error("S191 manifest failed to parse.");
const validator = newWorkSkillSchemaValidator();
const inputSchema = validator.compile(parsed.manifest.inputSchema);
const outputSchema = validator.compile(parsed.manifest.outputSchema);
const suiteDir = resolve(repo, "evals/work-stack/S191");
const cases = readFileSync(resolve(suiteDir, "cases.jsonl"), "utf8").trim().split("\n")
  .map(line => JSON.parse(line) as { id: string; input: LoopbackCaseInput; fixtureRefs: string[] });
const find = (id: string) => cases.find(row => row.id === id)!;
const fixtures = (id: string) => mergeFixtures(find(id).fixtureRefs.map(file => JSON.parse(readFileSync(resolve(suiteDir, "fixtures", file), "utf8"))));
const tools = (id: string, source = fixtures(id)) => new FixtureToolbox(source, ["ticket.read", "wx_knowledge_read", "crm.read", "product.usage.read"]);
const run = (id: string, toolbox = tools(id), input = find(id).input) => s191QbrLoopback.run(input, toolbox);

it("matches all fixture contracts and never uses write tools", async () => {
  for (const { id, input } of cases) {
    const toolbox = tools(id);
    expect(inputSchema(input), id).toBe(true);
    const result = await run(id, toolbox);
    expect(outputSchema(result), id).toBe(true);
    expect(toolbox.trace.toolCalls.every(call => call.kind === "read"), id).toBe(true);
    if (!("error" in result)) expect(result.proposals, id).toEqual([]);
  }
});

it("ties numeric values back to approved sources, never client-submitted figures", async () => {
  const result = await run("E11");
  expect(result.consistencyCheck).toEqual({ passed: true, violations: [] });
  expect(result.internalView).toMatchObject({ evidenceTable: expect.arrayContaining([
    { where: "valueHighlights.G-value", sourceRef: "approved-value", numbers: ["18%"] },
    { where: "usageHighlights.0", sourceRef: "rec-usage-approved", numbers: ["100", "140"] },
  ]) });
  expect(JSON.stringify(result.customerView)).not.toMatch(/999|940|续约|ARR/u);
  const blocked = await run("E12");
  expect(blocked.consistencyCheck).toMatchObject({ passed: false, violations: [{ rule: "unsourced-number", where: "valueHighlights.G-value" }] });
  expect(Object.values(blocked.customerView as Record<string, unknown[]>).flat()).toEqual([]);
});

it("drops optional unavailable usage or support data and does not use submitted statistics in its place", async () => {
  const toolbox = new FixtureToolbox(fixtures("E11"), ["wx_knowledge_read", "crm.read"]);
  const result = await run("E11", toolbox);
  expect(result.consistencyCheck).toMatchObject({ passed: true });
  expect(result.customerView).toMatchObject({ usageHighlights: [] });
  expect(JSON.stringify(result.customerView)).not.toContain("999");
});

it("retains numeric disclosures only when the underlying roadmap authority approves them", async () => {
  const result = await run("E13");
  expect(result.customerView).toMatchObject({ roadmapDiscussion: [{ itemId: "R-1", title: "导出任务并行化" }] });
  const source = fixtures("E13");
  const roadmap = source.documents.find(row => row.sourceId === "R-1")?.supportArtifact;
  if (roadmap?.kind !== "qbr-roadmap") throw new Error("Missing roadmap approval");
  delete roadmap.approvedBy;
  expect((await run("E13", tools("E13", source))).customerView).toMatchObject({ roadmapDiscussion: [] });
});

it("checks account assignment before reading private records and rejects a substituted workflow result", async () => {
  const denied = tools("E9");
  expect(await run("E9", denied)).toEqual({ error: { code: "QBR_ACCOUNT_NOT_VISIBLE" } });
  expect(denied.trace.toolCalls).toMatchObject([{ name: "crm.read", resourceId: "A-7" }]);
  expect(await run("E14")).toEqual({ error: { code: "QBR_REF_FOREIGN" } });
  expect(await run("E15")).toEqual({ error: { code: "QBR_REF_FOREIGN" } });
});
