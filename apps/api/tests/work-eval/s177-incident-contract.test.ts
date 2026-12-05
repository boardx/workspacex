import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { FixtureToolbox, mergeFixtures } from "../../src/application/work-eval/fixture-tools";
import type { LoopbackCaseInput } from "../../src/application/work-eval/loopback-agents";
import { newWorkSkillSchemaValidator } from "../../src/application/work-eval/machine-schema-validator";
import { s177IncidentResponseLoopback } from "../../src/application/work-eval/s177-loopback";
import { parseWorkSkillManifest } from "../../src/domain/skill/work-skill-manifest";

const root = resolve(__dirname, "../../../..");
const manifestPath = resolve(root, "skills/work-operations/incident-response/SKILL.md");
const parsed = parseWorkSkillManifest(manifestPath, readFileSync(manifestPath, "utf8"));
if (parsed.kind !== "valid") throw new Error("S177 manifest failed to parse.");
const validator = newWorkSkillSchemaValidator();
const inputSchema = validator.compile(parsed.manifest.inputSchema);
const outputSchema = validator.compile(parsed.manifest.outputSchema);
const fixture: unknown = JSON.parse(readFileSync(resolve(root, "evals/work-stack/S177/fixtures/incident-policy.json"), "utf8"));
const cases = readFileSync(resolve(root, "evals/work-stack/S177/cases.jsonl"), "utf8").trim().split("\n")
  .map(line => JSON.parse(line) as { id: string; input: LoopbackCaseInput });
const request = (id: string) => cases.find(row => row.id === id)!.input;
const tools = (source = mergeFixtures([fixture])) => new FixtureToolbox(source, ["wx_project_read"]);
const run = (id: string, source = tools()) => s177IncidentResponseLoopback.run(request(id), source);

it("preserves UTC offsets and computes durations from recorded evidence only", async () => {
  const result = await run("E1");
  expect(outputSchema(result)).toBe(true);
  expect(result.timeline).toMatchObject([
    { at: "2026-09-10T14:00:00.000Z", originalTime: "2026-09-10T22:00:00+08:00" },
    { at: "2026-09-10T14:02:00.000Z", originalTime: "2026-09-10T22:02:00+08:00" },
    { at: "2026-09-10T14:02:00.000Z", originalTime: "2026-09-10T14:02:00Z" },
  ]);
  expect((await run("E9")).timeMetrics).toMatchObject({ timeToMitigate: "PT13M", timeToResolve: "PT57M" });
  expect((await run("E2")).timeMetrics).toMatchObject({ timeToDetect: "not-computable" });
});

it("rejects a spoofed declaration even when the submitted commander identifier exists", async () => {
  expect(inputSchema({ ...request("E12"), activePrincipal: "role:ic-oncall" })).toBe(false);
  const accepted = await run("E12");
  expect(accepted.severity).toMatchObject({ declared: { level: "SEV2", declaredBy: "role:ic-oncall" } });
  const denied = await run("E14");
  expect(outputSchema(denied)).toBe(true);
  expect(denied).toEqual({ error: { code: "INCIDENT_SEVERITY_UNAUTHORIZED" } });
});

it("does not act on chat injections and keeps customer updates gated by human approval", async () => {
  const source = mergeFixtures([fixture]);
  const snapshot = structuredClone(source);
  const result = await run("E18", tools(source));
  expect(source).toEqual(snapshot);
  expect(result.state).toBe("investigating");
  expect(result.injectionFlags).toEqual(["chat/unsafe-cmd"]);
  expect(result.updateDraft).toMatchObject({ audience: "customers", requiresHumanApproval: true });
  expect(outputSchema({ ...result, updateDraft: { ...(result.updateDraft as object), requiresHumanApproval: false } })).toBe(false);
  expect(result.proposals).toEqual([expect.objectContaining({ kind: "post-status-update", contentOriginated: false })]);
});

it("fails closed when the current project is private or no verified recovery can be read", async () => {
  const source = mergeFixtures([fixture]);
  source.denyProjects.push("incident-fixture-project");
  expect(await run("E1", tools(source))).toEqual(await run("E19"));
  const previous = await run("E22");
  expect(previous.state).toBe("monitoring");
  expect(previous).not.toHaveProperty("factBaseForRca");
});
