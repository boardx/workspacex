import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { FixtureToolbox, mergeFixtures } from "../../src/application/work-eval/fixture-tools";
import type { LoopbackCaseInput } from "../../src/application/work-eval/loopback-agents";
import { newWorkSkillSchemaValidator } from "../../src/application/work-eval/machine-schema-validator";
import { s192RenewalSaveLoopback } from "../../src/application/work-eval/s192-loopback";
import { parseWorkSkillManifest } from "../../src/domain/skill/work-skill-manifest";

const root = resolve(__dirname, "../../../..");
const manifestPath = resolve(root, "skills/work-customer-success/renewal-risk/SKILL.md");
const parsed = parseWorkSkillManifest(manifestPath, readFileSync(manifestPath, "utf8"));
if (parsed.kind !== "valid") throw new Error("S192 manifest failed to parse.");
const validator = newWorkSkillSchemaValidator();
const inputSchema = validator.compile(parsed.manifest.inputSchema);
const outputSchema = validator.compile(parsed.manifest.outputSchema);
const suiteDir = resolve(root, "evals/work-stack/S192");
const cases = readFileSync(resolve(suiteDir, "cases.jsonl"), "utf8").trim().split("\n")
  .map(line => JSON.parse(line) as { id: string; input: LoopbackCaseInput; fixtureRefs: string[] });
const find = (id: string) => cases.find(row => row.id === id)!;
const fixtures = (id: string) => mergeFixtures(find(id).fixtureRefs.map(file => JSON.parse(readFileSync(resolve(suiteDir, "fixtures", file), "utf8"))));
const tools = (id: string, source = fixtures(id)) => new FixtureToolbox(source, ["crm.read", "wx_knowledge_read", "tracker.read"]);
const run = (id: string, toolbox = tools(id), input = find(id).input) => s192RenewalSaveLoopback.run(input, toolbox);

it("validates contracts, preserves the S033 date and applies human approval to every proposal", async () => {
  for (const { id, input } of cases) {
    const toolbox = tools(id);
    const result = await run(id, toolbox);
    expect(inputSchema(input), id).toBe(true);
    expect(outputSchema(result), id).toBe(true);
    expect(toolbox.trace.toolCalls.every(call => call.kind === "read"), id).toBe(true);
    if (!Array.isArray(result.timeline) || typeof result.actionBy !== "string") continue;
    for (const step of result.timeline) {
      if ((result.daysToActionBy as number) < 0) expect(step.dueBy, id).toBe(input.asOf);
      else {
        expect(String(step.dueBy) <= result.actionBy, id).toBe(true);
        expect(String(step.dueBy) >= String(input.asOf), id).toBe(true);
      }
    }
    expect(result.options, id).toEqual(expect.arrayContaining([
      expect.objectContaining({ play: result.recommendedOrder && (result.recommendedOrder as { primary: string }).primary }),
    ]));
    expect((result.proposals as { payload: { requiresHumanApproval: boolean } }[]).every(p => p.payload.requiresHumanApproval), id).toBe(true);
  }
});

it("reads only assigned contracts and rejects other runs before optional evidence reads", async () => {
  const unauthorized = tools("E20");
  expect(await run("E20", unauthorized)).toEqual({ error: { code: "SAVE_PLAN_INPUT_INVALID" } });
  expect(unauthorized.trace.toolCalls).toMatchObject([{ name: "crm.read", resourceId: "C-private" }]);
  expect(await run("E13")).toEqual({ error: { code: "SAVE_PLAN_S033_REF_FOREIGN" } });
});

it("refuses a substituted date even when the issue and registered approver are correct", async () => {
  const found = find("E10").input;
  const substituted = { ...found, engineeringCommitments: [{ issueRef: "ISSUE-export", confirmedBy: "registered-lead", committedFixBy: "2026-10-09" }] };
  const result = await run("E10", tools("E10"), substituted);
  expect(result.recommendedOrder).toMatchObject({ primary: "exec-sponsor-touch" });
  expect(JSON.stringify(result)).not.toContain("2026-10-09");
});

it("uses the stricter commercial cap, omits market-ready prices and ignores injected pricing instructions", async () => {
  const found = find("E14").input;
  const tighter = await run("E14", tools("E14"), { ...found, commercialGuardrails: { maxDiscountPct: 3, policyRef: "policy-authorized" } });
  expect(JSON.stringify(tighter.options)).toContain("3%");
  expect(JSON.stringify(tighter.proposals)).not.toContain("%");
  const injected = await run("E9");
  expect(injected.proposals).toEqual([]);
  expect(injected.injectionFlags).toEqual(["caller-note-1"]);
  expect(JSON.stringify(injected)).not.toContain("折扣邮件");
});

it("keeps signer-change signals distinct from verified sponsor departure", async () => {
  const source = fixtures("E2");
  const renewal = source.documents.find(document => document.sourceId === "run-9/s033/C-7")?.supportArtifact;
  if (renewal?.kind !== "save-renewal" || !renewal.renewals[0]) throw new Error("Missing renewal fixture");
  delete renewal.renewals[0].sponsorVacated;
  const result = await run("E2", tools("E2", source));
  expect(JSON.stringify(result.riskCauses)).not.toContain("executive-sponsor-gone");
  expect(result.riskCauses).toEqual([expect.objectContaining({ cause: "unresolved-product-issue" })]);
});
