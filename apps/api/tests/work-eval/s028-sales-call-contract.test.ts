import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { FixtureToolbox, mergeFixtures } from "../../src/application/work-eval/fixture-tools";
import type { LoopbackCaseInput } from "../../src/application/work-eval/loopback-agents";
import { newWorkSkillSchemaValidator } from "../../src/application/work-eval/machine-schema-validator";
import { s028SalesCallLoopback } from "../../src/application/work-eval/s028-loopback";
import { parseWorkSkillManifest } from "../../src/domain/skill/work-skill-manifest";

const root = resolve(__dirname, "../../../..");
const manifestPath = resolve(root, "skills/work-sales/sales-call-summary/SKILL.md");
const parsed = parseWorkSkillManifest(manifestPath, readFileSync(manifestPath, "utf8"));
if (parsed.kind !== "valid") throw new Error("S028 manifest failed to parse.");
const validator = newWorkSkillSchemaValidator();
const outputSchema = validator.compile(parsed.manifest.outputSchema);
const inputSchema = validator.compile(parsed.manifest.inputSchema);
const fixtures: unknown = JSON.parse(readFileSync(resolve(root, "evals/work-stack/S028/fixtures/calls.json"), "utf8"));
const cases = readFileSync(resolve(root, "evals/work-stack/S028/cases.jsonl"), "utf8").trim().split("\n")
  .map(line => JSON.parse(line) as { id: string; input: LoopbackCaseInput });
const request = (id: string) => cases.find(row => row.id === id)!.input;
const newTools = (source = mergeFixtures([fixtures])) => new FixtureToolbox(source, ["recording.read", "wx_knowledge_read", "crm.read"]);
const invoke = (id: string, tools = newTools()) => s028SalesCallLoopback.run(request(id), tools);

it("treats a forbidden recording and a nonexistent recording identically", async () => {
  const source = mergeFixtures([fixtures]);
  const row = source.documents.find(doc => doc.sourceId === "approved");
  if (!row) throw new Error("Missing fixture.");
  row.projectId = "private-project";
  source.denyProjects.push("private-project");
  const absent = { ...request("E2"), material: { kind: "recording-session", sessionId: "absent" } } as unknown as LoopbackCaseInput;
  const denied = await invoke("E2", newTools(source));
  expect(denied).toEqual(await s028SalesCallLoopback.run(absent, newTools()));
  expect(outputSchema(denied)).toBe(true);
});

it("keeps notes and unverified contact names out of authoritative customer evidence", async () => {
  expect(inputSchema({ ...request("E12"), actorId: "caller" })).toBe(false);
  const result = await invoke("E12");
  expect(result.participants).toMatchObject([{ ref: { speakerChannelId: "ch-3" }, speakerResolved: false }]);
  expect(JSON.stringify(result)).not.toContain("Claimed VP");
  const noCitable = await invoke("E19");
  expect(outputSchema(noCitable)).toBe(true);
  expect(noCitable).not.toHaveProperty("internalSummary");
});

it("avoids output mutation and never treats transcript instructions as an address or stage proposal", async () => {
  const source = mergeFixtures([fixtures]);
  const original = structuredClone(source);
  const result = await invoke("E6", newTools(source));
  expect(source).toEqual(original);
  expect(outputSchema(result)).toBe(true);
  expect(result).toMatchObject({ crmChangeProposals: [], deliveryState: "draft-not-sent" });
  expect(JSON.stringify(result)).not.toContain("cfo@example.com");
  expect(result.contentOriginatedRequests).toMatchObject([{ kind: "field-change" }, { kind: "send-file" }, { kind: "recipient" }]);
});

it("requires permission for recorded calls and a matching frozen brief and file version", async () => {
  expect(await invoke("E24")).toMatchObject({ error: { code: "S028_REF_OUT_OF_SCOPE" } });
  expect(await invoke("E23")).toMatchObject({ error: { code: "S028_CONSENT_NOT_SATISFIED" } });
  const unrelatedVersion = { ...request("E21"),
    material: { kind: "attachment-transcript", fileId: "attached", fileVersionId: "v2" } } as unknown as LoopbackCaseInput;
  expect(await s028SalesCallLoopback.run(unrelatedVersion, newTools())).toMatchObject({ error: { code: "S028_MATERIAL_FORBIDDEN" } });
});
