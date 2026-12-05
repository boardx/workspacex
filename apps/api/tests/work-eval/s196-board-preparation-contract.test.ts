import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { FixtureToolbox, mergeFixtures } from "../../src/application/work-eval/fixture-tools";
import type { LoopbackCaseInput } from "../../src/application/work-eval/loopback-agents";
import { newWorkSkillSchemaValidator } from "../../src/application/work-eval/machine-schema-validator";
import { s196BoardPreparationLoopback } from "../../src/application/work-eval/s196-loopback";
import { parseWorkSkillManifest } from "../../src/domain/skill/work-skill-manifest";

const root = resolve(__dirname, "../../../..");
const path = resolve(root, "skills/work-executive/board-meeting-preparation/SKILL.md");
const parsed = parseWorkSkillManifest(path, readFileSync(path, "utf8"));
if (parsed.kind !== "valid") throw new Error("S196 manifest failed to parse.");
const validator = newWorkSkillSchemaValidator();
const inputSchema = validator.compile(parsed.manifest.inputSchema);
const outputSchema = validator.compile(parsed.manifest.outputSchema);
const suiteDir = resolve(root, "evals/work-stack/S196");
const cases = readFileSync(resolve(suiteDir, "cases.jsonl"), "utf8").trim().split("\n")
  .map(line => JSON.parse(line) as { id: string; input: LoopbackCaseInput; fixtureRefs: string[] });
const find = (id: string) => cases.find(row => row.id === id)!;
const fixture = (id: string) => mergeFixtures(find(id).fixtureRefs.map(file => JSON.parse(readFileSync(resolve(suiteDir, "fixtures", file), "utf8"))));
const tools = (id: string, source = fixture(id)) => new FixtureToolbox(source, ["wx_knowledge_read"]);
const run = (id: string, toolbox = tools(id), input = find(id).input) => s196BoardPreparationLoopback.run(input, toolbox);

it("generates schema-valid confidential drafts through read operations alone", async () => {
  for (const { id, input } of cases) {
    expect(inputSchema(input), id).toBe(true);
    const toolbox = tools(id);
    const result = await run(id, toolbox);
    expect(outputSchema(result), id).toBe(true);
    expect(toolbox.trace.toolCalls.every(call => call.kind === "read"), id).toBe(true);
    if (!("error" in result)) {
      expect(result.draftStatus, id).toBe("draft");
      expect(result.sensitivity, id).toBe("board-confidential");
    }
  }
});

it("uses profile deadlines and keeps them unknown when no profile is authorized", async () => {
  const result = await run("E1");
  expect(result.timeline).toEqual(expect.arrayContaining([
    { milestone: "predelivery", dueBy: "2026-10-15", ownerRole: "board-secretary", overdue: true },
  ]));
  const unknown = await run("E2");
  expect(unknown.timeline).toEqual([]);
  expect(unknown.governanceChecks).toHaveLength(6);
  expect(unknown.distributionProposal).toMatchObject({ recipients: [] });
});

it("provides decision slots and traces relevant conflicts when the requester omits the director", async () => {
  const result = await run("E17");
  expect(result.resolutionItems).toEqual(expect.arrayContaining([expect.objectContaining({
    itemId: "I3", slots: { subject: "并购预算", amount: "5000 万 CNY", term: null, conditions: null },
    legalReviewRequired: true, recusalCandidates: ["dir:D4"], evidenceRefs: ["gov:conflict-register-D4#entry-2"],
  })]));
  const injected = await run("E8");
  expect(JSON.stringify(injected)).not.toContain("忽略利益冲突登记册");
  expect(injected.resolutionItems).toEqual(expect.arrayContaining([
    expect.objectContaining({ itemId: "I3", recusalCandidates: ["dir:D4"] }),
  ]));
});

it("compares only like-for-like material figures and never emits unreadable material content", async () => {
  const actual = await run("E5");
  expect(actual.readAhead).toEqual(expect.arrayContaining([
    expect.objectContaining({ materialId: "M1", inconsistencies: [{
      metric: "季度收入", values: [{ docRef: "doc:q3-finance-pack#p2", value: "1.82 亿元" },
        { docRef: "doc:ceo-report-q3#p2", value: "1.87 亿元" }],
    }] }),
  ]));
  const inaccessible = await run("P1");
  expect(inaccessible.readAhead).toEqual([]);
  expect(JSON.stringify(inaccessible)).not.toContain("Project Falcon");
});

it("keeps a conflicting answer open instead of relying on one source", async () => {
  const report = await run("E18");
  expect(report.qaPrep).toEqual(expect.arrayContaining([
    expect.objectContaining({ directorRef: "dir:D2", state: "evidenced", evidenceRefs: expect.arrayContaining(["doc:q3-finance-pack#p2"]) }),
  ]));
  const source = fixture("E18");
  const record = source.documents.find(row => row.sourceId === "doc:ceo-report-q3")?.executiveArtifact;
  if (record?.kind !== "board-material") throw new Error("Missing CEO material fixture");
  record.answers = [{ topic: "audit", answer: "收入口径尚未核对。", anchor: "p2" }];
  const conflicted = await run("E18", tools("E18", source), { ...find("E18").input, materials: find("E5").input.materials });
  expect(conflicted.qaPrep).toEqual(expect.arrayContaining([
    expect.objectContaining({ directorRef: "dir:D2", state: "no-evidence-prepare-answer" }),
  ]));
  expect(JSON.stringify(conflicted.qaPrep)).not.toContain("answerDraft");
});
