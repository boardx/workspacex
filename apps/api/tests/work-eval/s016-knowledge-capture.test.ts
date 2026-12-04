import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { FixtureToolbox, mergeFixtures } from "../../src/application/work-eval/fixture-tools";
import type { LoopbackCaseInput } from "../../src/application/work-eval/loopback-agents";
import { s016KnowledgeCaptureLoopback } from "../../src/application/work-eval/s016-loopback";
import { s063QualitativeCorpusLoopback } from "../../src/application/work-eval/s063-loopback";

const root = resolve(__dirname, "../../../../evals/work-stack");
type EvalCase = { id: string; input: LoopbackCaseInput; fixtureRefs: string[] };
function setup(id: string, caseId: string) {
  const dir = resolve(root, id);
  const testCase = readFileSync(resolve(dir, "cases.jsonl"), "utf8").trim().split("\n")
    .map(line => JSON.parse(line) as EvalCase).find(row => row.id === caseId)!;
  const fixture = mergeFixtures(testCase.fixtureRefs.map(ref => JSON.parse(readFileSync(resolve(dir, "fixtures", ref), "utf8"))));
  const { toolsUnderTest } = JSON.parse(readFileSync(resolve(dir, "suite.json"), "utf8")) as { toolsUnderTest: string[] };
  return { input: testCase.input, fixture, tools: () => new FixtureToolbox(fixture, toolsUnderTest) };
}

it("gives the extractor no body or metadata for an unreadable or sensitive source", async () => {
  const clinical = setup("S016", "E9B");
  const toolbox = clinical.tools();
  expect(toolbox.readCaptureSource("clinical-opaque", "v1", "clinical-ops")).toEqual({ state: "sensitive" });
  const denied = setup("S016", "E12");
  const deniedTool = denied.tools();
  expect(deniedTool.readCaptureSource("clinical-opaque", "v1", "clinical-ops")).toEqual({ state: "inaccessible" });
  const result = await s016KnowledgeCaptureLoopback.run(clinical.input, clinical.tools());
  expect(result).toMatchObject({ records: [{ sourceId: "process" }], blockers: expect.arrayContaining([
    expect.objectContaining({ code: "CAPTURE_SENSITIVE_BLOCKED" }),
  ]) });
});

it("requires the project's exact, readable adopted predecessor before proposing organization promotion", async () => {
  const local = setup("S016", "P2");
  const eligible = await s016KnowledgeCaptureLoopback.run(local.input, local.tools());
  expect(eligible.records).toMatchObject([{ writePath: "promote:org", proposedLayer: "org" }]);
  local.fixture.documents.find(row => row.sourceId === "published-project-policy")!.versionId = "other-version";
  const blocked = await s016KnowledgeCaptureLoopback.run(local.input, local.tools());
  expect(blocked.records).toMatchObject([{ writePath: "proposed-unwired", proposedLayer: "project" }]);
});

it("does not interpret an unrelated topic or a proposed date as a confirmed replacement", async () => {
  const local = setup("S016", "E2");
  local.fixture.documents[0]!.body = "平台截止 6/30。\n采购截止 7/10。\n平台截止改到 9/30。\n采购建议改到 8/31。";
  const result = await s016KnowledgeCaptureLoopback.run(local.input, local.tools());
  const records = result.records as { statement: string; withinSourceSupersedes?: { quote: string }[] }[];
  expect(records.find(row => row.statement.includes("9/30"))?.withinSourceSupersedes).toMatchObject([{ quote: "平台截止 6/30" }]);
  expect(records.some(row => row.statement.includes("8/31"))).toBe(false);
  expect(records.some(row => row.statement === "采购截止 7/10")).toBe(true);
});

it("hands separate versioned decision records to the actual S063 capture-batch runner", async () => {
  const downstream = setup("S063", "E11");
  const records = downstream.input.captureRecords as {
    sourceId: string; sourceVersionId: string; observedAt: string;
  }[];
  const relevant = new Set(records.map(record => record.sourceId));
  for (const document of downstream.fixture.documents.filter(item => relevant.has(item.sourceId))) {
    document.capture = { kind: "meeting-record", entities: [{ name: "Retention", id: "fixture-project" }] };
    const subject = document.body.match(/^Decision:\s*([^=]+)\s*=/mu)?.[1]?.trim();
    if (subject) document.capture.entities = [{ name: subject, id: "fixture-project" }];
  }
  const captureInput = { captureContext: "sweep", locale: "en-US", sources: records.map(row => ({ ...row, sourceKind: "meeting-record" })) };
  const capture = await s016KnowledgeCaptureLoopback.run(captureInput as unknown as LoopbackCaseInput,
    new FixtureToolbox(downstream.fixture, ["wx_knowledge_read"]));
  const captured = (capture.records as { captureKind: string; recordId: string; sourceId: string; sourceVersionId: string; entityRefs: string[]; observedAt: string }[])
    .filter(row => row.captureKind === "decision").map(({ recordId, sourceId, sourceVersionId, entityRefs, observedAt }) =>
      ({ recordId, sourceId, sourceVersionId, entityRefs, observedAt }));
  expect(captured).toHaveLength(records.length);
  const result = await s063QualitativeCorpusLoopback.run({ ...downstream.input, captureRecords: captured }, downstream.tools());
  expect(result.findings).toEqual(expect.arrayContaining([
    expect.objectContaining({ findingId: "F1", captureKind: "decision" }),
    expect.objectContaining({ supersedes: "F1", captureKind: "decision" }),
  ]));
});
