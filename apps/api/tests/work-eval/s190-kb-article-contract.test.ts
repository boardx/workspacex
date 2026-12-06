import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { FixtureToolbox, mergeFixtures } from "../../src/application/work-eval/fixture-tools";
import type { LoopbackCaseInput } from "../../src/application/work-eval/loopback-agents";
import { newWorkSkillSchemaValidator } from "../../src/application/work-eval/machine-schema-validator";
import { s190KbArticleLoopback } from "../../src/application/work-eval/s190-loopback";
import { parseWorkSkillManifest } from "../../src/domain/skill/work-skill-manifest";

const root = resolve(__dirname, "../../../..");
const path = resolve(root, "skills/work-customer-success/kb-article/SKILL.md");
const parsed = parseWorkSkillManifest(path, readFileSync(path, "utf8"));
if (parsed.kind !== "valid") throw new Error("S190 manifest failed to parse.");
const validator = newWorkSkillSchemaValidator();
const validInput = validator.compile(parsed.manifest.inputSchema);
const validOutput = validator.compile(parsed.manifest.outputSchema);
const suiteDir = resolve(root, "evals/work-stack/S190");
const cases = readFileSync(resolve(suiteDir, "cases.jsonl"), "utf8").trim().split("\n")
  .map(line => JSON.parse(line) as { id: string; input: LoopbackCaseInput; fixtureRefs: string[] });
const find = (id: string) => cases.find(row => row.id === id)!;
const source = (id: string) => mergeFixtures(find(id).fixtureRefs.map(file => JSON.parse(readFileSync(resolve(suiteDir, "fixtures", file), "utf8"))));
const tools = (id: string, fixture = source(id)) => new FixtureToolbox(fixture, ["ticket.read", "wx_knowledge_read"]);
const run = (id: string, toolbox = tools(id), input = find(id).input) => s190KbArticleLoopback.run(input, toolbox);

it("validates fixtures against the published schema and emits no immediate write effects", async () => {
  for (const { id, input } of cases) {
    expect(validInput(input), id).toBe(true);
    const toolbox = tools(id);
    const result = await run(id, toolbox);
    expect(validOutput(result), id).toBe(true);
    expect(toolbox.trace.toolCalls.every(call => call.kind === "read"), id).toBe(true);
    if (typeof result.status !== "string") continue;
    expect(result.status, id).toBe("draft");
    if (Array.isArray(result.proposals)) {
      expect(result.proposals.every(p => p.payload.requiresHumanApproval === true && p.contentOriginated === false), id).toBe(true);
    }
  }
});

it("redacts all public output fields and never echoes values into the redaction log", async () => {
  const fixture = source("E3");
  const confirmation = fixture.documents.find(row => row.sourceId === "verified-resolution-e3")?.supportArtifact;
  const content = confirmation?.kind === "kb-confirmation" ? confirmation.publicBody?.["zh-CN"] : undefined;
  if (!content) throw new Error("Missing public draft fixture");
  content.title += " 星河科技有限公司";
  content.searchTerms.push("account-secret-id");
  content.sections.push({ kind: "related", content: "联系 case@example.test 或看 INC-9988。", altText: "工单 ENG-123" });
  const report = await run("E3", tools("E3", fixture));
  expect(report.redactionLog).toEqual(expect.arrayContaining([
    expect.objectContaining({ category: "customer-name", count: 2 }),
    expect.objectContaining({ category: "internal-ticket-id" }),
  ]));
  expect(JSON.stringify(report)).not.toMatch(/星河科技|case@example\.test|INC-9988|ENG-123|account-secret-id/u);
});

it("requires a verified fallback before surfacing a destructive step and leads with its warning", async () => {
  const report = await run("E7");
  const sections = report.sections as { kind: string; content: string }[];
  const destructive = sections.find(section => section.content.includes("删除本地配置目录"));
  expect(destructive?.content.split("\n")).toMatchObject([
    expect.stringContaining("警告"), expect.stringContaining("恢复备份"), expect.stringContaining("删除本地配置目录"),
  ]);
  const incomplete = await run("E17");
  expect(incomplete.gaps).toEqual(expect.arrayContaining(["destructive-step-rollback", "image-alt-text"]));
  expect(JSON.stringify(incomplete)).not.toContain("删除旧配置");
});

it("publishes only authorized fact wording and rejects a resolution from a different workflow run", async () => {
  const safe = await run("E9");
  expect(safe.sourceRefs).toEqual(["approved-evidence-e9"]);
  expect(JSON.stringify(safe)).not.toMatch(/私有缓存诊断|KB-302|内部缓存调优手册/u);
  const fixture = source("E1");
  const confirmation = fixture.documents.find(row => row.sourceId === "verified-resolution-e1")?.supportArtifact;
  if (confirmation?.kind !== "kb-confirmation") throw new Error("Missing confirmation fixture");
  confirmation.runId = "another-run";
  expect(await run("E1", tools("E1", fixture))).toEqual({ error: { code: "KB_RESOLUTION_UNCONFIRMED" } });
});

it("never updates an article from a different version range", async () => {
  const merging = await run("E4");
  const different = await run("E19");
  expect(merging.relation).toEqual({ kind: "merge-into", targetId: "KB-301" });
  expect(different.relation).toEqual({ kind: "new" });
});
