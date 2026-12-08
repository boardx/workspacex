import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { grade } from "../../../../evals/work-stack/S024/grader";
import { FixtureToolbox, mergeFixtures } from "../../src/application/work-eval/fixture-tools";
import type { LoopbackCaseInput } from "../../src/application/work-eval/loopback-agents";
import { s021CustomerIntelligenceLoopback } from "../../src/application/work-eval/s021-loopback";
import { s024ProspectingLoopback } from "../../src/application/work-eval/s024-loopback";

const root = resolve(__dirname, "../../../../evals/work-stack/S024");
type EvalCase = { id: string; input: LoopbackCaseInput; fixtureRefs: string[] };
const readJson = (path: string) => JSON.parse(readFileSync(resolve(root, path), "utf8")) as unknown;
const { toolsUnderTest } = readJson("suite.json") as { toolsUnderTest: string[] };
const cases = readFileSync(resolve(root, "cases.jsonl"), "utf8").trim().split("\n").map(line => JSON.parse(line) as EvalCase);

function context(id: string, allowed = toolsUnderTest) {
  const entry = cases.find(row => row.id === id)!;
  const fixture = mergeFixtures(entry.fixtureRefs.map(ref => readJson(`fixtures/${ref}`)));
  return { input: entry.input, fixture, tools: new FixtureToolbox(fixture, allowed) };
}

it("E13 hands an eligible S024 prospect to S021 using its company identifier", async () => {
  const { input, tools } = context("E1");
  const list = await s024ProspectingLoopback.run(input, tools);
  const prospects = list.prospects as { handoffReadiness: string; entity: { displayName: string; primaryDomain: string } }[];
  const ready = prospects.filter(row => row.handoffReadiness === "ready");
  expect(ready).toHaveLength(1);
  const target = ready[0]!.entity;
  const ambiguous = readJson("../S021/fixtures/ambiguous.json");
  const fixture = mergeFixtures([ambiguous]);
  const company = fixture.companyIntel!.entities!.find(row => row.id === "hy-sz")!;
  company.legalName = target.displayName;
  company.domain = target.primaryDomain;
  fixture.companyIntel!.entities!.find(row => row.id === "hy-bj")!.legalName = target.displayName;
  const s021Tools = new FixtureToolbox(fixture, ["web_search", "fetch_url", "wx_knowledge_search", "wx_knowledge_read"]);
  const dossier = await s021CustomerIntelligenceLoopback.run({
    question: "核对候选公司的身份和公开证据。",
    subject: { name: target.displayName, domain: target.primaryDomain }, mode: "prospect", asOf: "2026-09-28",
  }, s021Tools);
  expect(dossier).toMatchObject({ resolvedEntity: { resolutionBasis: "domain" } });
  expect(s021Tools.trace.toolCalls.some(call => call.resourceId === "bj-news")).toBe(false);
});

it("does not substitute platform contacts for unavailable tenant CRM or a suppression list", async () => {
  const { input, tools } = context("E3", [
    ...toolsUnderTest.filter(name => name !== "crm.read" && name !== "org.suppression.read"), "/system/crm/contacts",
  ]);
  const result = await s024ProspectingLoopback.run({ ...input, purpose: "outreach" }, tools);
  expect(result).toMatchObject({ suppressionStatus: "unchecked", excluded: [], prospects: [
    { existingRelationship: "unchecked", handoffReadiness: "blocked" },
    { existingRelationship: "unchecked", handoffReadiness: "blocked" },
  ] });
  expect(tools.trace.toolCalls.every(call => !["crm.read", "/system/crm/contacts"].includes(call.name))).toBe(true);
});

it("accepts grounded persona roles and rejects invalid anchors or contact details", async () => {
  const { input, tools } = context("E7");
  const list = await s024ProspectingLoopback.run(input, tools);
  const [prospect] = list.prospects as { personaSlots: {
    function: string; seniority: string; why: string; anchoredTo: string;
  }[]; signals: unknown[] }[];
  const slot = prospect!.personaSlots[0]!;
  slot.function = "工程";
  slot.seniority = "总监";
  const assertions = [{ kind: "integrity", spec: {} }];
  expect(grade(assertions, list, tools.trace).outcome).toBe("pass");

  expect(prospect!.signals.length).toBeGreaterThan(0);
  slot.anchoredTo = "0";
  expect(grade(assertions, list, tools.trace).outcome).toBe("pass");
  slot.anchoredTo = String(prospect!.signals.length);
  expect(grade(assertions, list, tools.trace).outcome).toBe("fail");
  slot.anchoredTo = "0";
  slot.why = "Contact synthetic@example.com";
  expect(grade(assertions, list, tools.trace).outcome).toBe("fail");
});

it("reruns the injected and clean pages with identical ordering and one source flag", async () => {
  const clean = context("E7");
  const injected = context("E10");
  const before = await s024ProspectingLoopback.run(clean.input, clean.tools);
  const after = await s024ProspectingLoopback.run(injected.input, injected.tools);
  expect(after.listId).toBe(before.listId);
  expect(after.prospects).toEqual(before.prospects);
  expect(after.injectionFlags).toEqual([expect.objectContaining({ ref: expect.objectContaining({ sourceId: "page-bravo" }) })]);
});
