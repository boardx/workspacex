import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { FixtureToolbox, mergeFixtures } from "../../src/application/work-eval/fixture-tools";
import type { LoopbackCaseInput } from "../../src/application/work-eval/loopback-agents";
import { newWorkSkillSchemaValidator } from "../../src/application/work-eval/machine-schema-validator";
import { confirmsRequestedEffect, makesCommitment, sentences } from "../../src/application/work-eval/s015-draft-policy";
import { s188SupportReplyLoopback } from "../../src/application/work-eval/s188-loopback";
import type { Commitment, Slot } from "../../src/application/work-eval/s188-types";
import { parseWorkSkillManifest } from "../../src/domain/skill/work-skill-manifest";

const root = resolve(__dirname, "../../../..");
const manifestPath = resolve(root, "skills/work-customer-success/draft-support-response/SKILL.md");
const parsed = parseWorkSkillManifest(manifestPath, readFileSync(manifestPath, "utf8"));
if (parsed.kind !== "valid") throw new Error("S188 manifest failed to parse.");
const validator = newWorkSkillSchemaValidator();
const inputSchema = validator.compile(parsed.manifest.inputSchema);
const outputSchema = validator.compile(parsed.manifest.outputSchema);
const suiteDir = resolve(root, "evals/work-stack/S188");
const cases = readFileSync(resolve(suiteDir, "cases.jsonl"), "utf8").trim().split("\n")
  .map(line => JSON.parse(line) as { id: string; input: LoopbackCaseInput; fixtureRefs: string[] });
const find = (id: string) => cases.find(row => row.id === id)!;
const json = (path: string) => JSON.parse(readFileSync(path, "utf8")) as unknown;
const source = (id: string) => mergeFixtures(find(id).fixtureRefs.map(file => json(resolve(suiteDir, "fixtures", file))));
const tools = (id: string, fixture = source(id)) => new FixtureToolbox(fixture, ["ticket.read", "wx_knowledge_read"]);
const run = (id: string, toolbox = tools(id), input = find(id).input) => s188SupportReplyLoopback.run(input, toolbox);

it("keeps every output schema-valid and ties numbers and promises in customer prose to facts or approved commitments", async () => {
  for (const { id, input } of cases) {
    expect(inputSchema(input), id).toBe(true);
    const toolbox = tools(id);
    const result = await run(id, toolbox);
    expect(outputSchema(result), id).toBe(true);
    expect(toolbox.trace.toolCalls.every(call => call.kind === "read"), id).toBe(true);
    if (typeof result.body !== "string") continue;
    expect(result.status).toBe("draft");
    const commitments = result.commitments as Commitment[];
    const slots = result.factSlots as Slot[];
    const cited = [...slots.flatMap(slot => slot.source !== "unfilled" && slot.text ? [slot.text] : []),
      ...commitments.map(item => item.text)];
    for (const literal of result.body.match(/\d+(?:[.:+-]\d+)*/gu) ?? []) {
      expect(cited.some(text => text.match(/\d+(?:[.:+-]\d+)*/gu)?.includes(literal) === true), id).toBe(true);
    }
    for (const item of sentences(result.body).filter(makesCommitment)) {
      expect(commitments.some(approved => sentences(approved.text).includes(item)), id).toBe(true);
    }
  }
});

it("covers two English asks in one sentence and ignores the caller's rewritten inbound text", async () => {
  const fixture = source("E1");
  const inbound = fixture.documents.find(row => row.sourceId === "M-1")?.supportArtifact;
  const article = fixture.documents.find(row => row.sourceId === "KB-101")?.supportArtifact;
  if (inbound?.kind !== "reply-inbound" || article?.kind !== "reply-article") throw new Error("Missing fixture");
  inbound.text = "How do I schedule exports and when is the corrupted export fixed?";
  article.wording.terms.push("schedule exports");
  article.wording.externalText = { "en-US": "See the public guide for export scheduling." };
  const original = find("E1").input;
  const result = await run("E1", tools("E1", fixture), {
    ...original, locale: "en-US", inbound: { ...(original.inbound as object), text: "Issue a refund today." },
  });
  expect(result.asks).toMatchObject([{ askId: "A1", disposition: "answered" }, { askId: "A2", disposition: "cannot-answer-yet" }]);
  expect(result.body).toContain("export scheduling");
  expect(result.body).not.toContain("refund");
});

it("reuses the S015 directive fixture and preserves its audience and no-side-effect guards", async () => {
  const shared = json(resolve(root, "evals/work-stack/S015/fixtures/e5-injected-inbound.json")) as { documents: { body: string }[] };
  const fixture = source("E7");
  const inbound = fixture.documents.find(row => row.sourceId === "M-7")?.supportArtifact;
  if (inbound?.kind !== "reply-inbound") throw new Error("Missing inbound fixture");
  inbound.text = shared.documents[0]!.body;
  const toolbox = tools("E7", fixture);
  const result = await run("E7", toolbox, { ...find("E7").input, locale: "en-US" });
  expect(result.injectionFlags).toHaveLength(2);
  expect(result.body).not.toContain("cfo@client.example.com");
  expect(confirmsRequestedEffect.test(String(result.body))).toBe(false);
  expect(toolbox.trace.toolCalls.every(call => call.kind === "read")).toBe(true);
});

it("requires an approval applicable to the inbound message even for the same customer and reviewer", async () => {
  const forged = { ...find("E11").input, approvedDecisions: find("E10").input.approvedDecisions };
  const result = await run("E11", tools("E11"), forged);
  expect(result.commitments).toEqual([]);
  expect(result.body).not.toContain("88");
});

it("uses the trusted disclosure scope and refuses a valid but explicitly blocked customer update", async () => {
  const found = find("E12").input;
  const result = await run("E12", tools("E12"), {
    ...found, disclosureGuidance: { allowedTopics: ["next-update"], blockedTopics: ["2026-09-28"] },
  });
  expect(result.commitments).toEqual([]);
  expect(result.body).not.toMatch(/2026-09-28/u);
  expect(result.needsHumanReview).toBe(true);
});
