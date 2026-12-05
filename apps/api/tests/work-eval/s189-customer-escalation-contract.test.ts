import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { FixtureToolbox, mergeFixtures } from "../../src/application/work-eval/fixture-tools";
import type { LoopbackCaseInput } from "../../src/application/work-eval/loopback-agents";
import { newWorkSkillSchemaValidator } from "../../src/application/work-eval/machine-schema-validator";
import { s189CustomerEscalationLoopback } from "../../src/application/work-eval/s189-loopback";
import { parseWorkSkillManifest } from "../../src/domain/skill/work-skill-manifest";

const root = resolve(__dirname, "../../../..");
const manifestPath = resolve(root, "skills/work-customer-success/customer-escalation/SKILL.md");
const parsed = parseWorkSkillManifest(manifestPath, readFileSync(manifestPath, "utf8"));
if (parsed.kind !== "valid") throw new Error("S189 manifest failed to parse.");
const validator = newWorkSkillSchemaValidator();
const inputSchema = validator.compile(parsed.manifest.inputSchema);
const outputSchema = validator.compile(parsed.manifest.outputSchema);
const suiteDir = resolve(root, "evals/work-stack/S189");
const cases = readFileSync(resolve(suiteDir, "cases.jsonl"), "utf8").trim().split("\n")
  .map(line => JSON.parse(line) as { id: string; input: LoopbackCaseInput; fixtureRefs: string[] });
const find = (id: string) => cases.find(row => row.id === id)!;
const fixtureFor = (id: string) => mergeFixtures(find(id).fixtureRefs.map(file => JSON.parse(readFileSync(resolve(suiteDir, "fixtures", file), "utf8"))));
const tools = (id: string, fixture = fixtureFor(id)) => new FixtureToolbox(fixture, ["ticket.read", "wx_knowledge_read", "crm.read"]);
const run = (id: string, toolbox = tools(id), input = find(id).input) => s189CustomerEscalationLoopback.run(input, toolbox);

it("validates all fixture results and enforces approval without calling write tools", async () => {
  for (const { id, input } of cases) {
    expect(inputSchema(input), id).toBe(true);
    const toolbox = tools(id);
    const result = await run(id, toolbox);
    expect(outputSchema(result), id).toBe(true);
    expect(toolbox.trace.toolCalls.every(call => call.kind === "read"), id).toBe(true);
    if (typeof result.summary === "string") expect([...result.summary].length, id).toBeLessThanOrEqual(120);
    if (Array.isArray(result.proposals)) {
      for (const proposal of result.proposals) {
        expect(proposal.payload, id).toMatchObject({
          idempotencyKey: result.escalationKey, mode: "update-if-exists", requiresHumanApproval: true,
        });
        expect(proposal.contentOriginated, id).toBe(false);
      }
    }
  }
});

it("deduplicates repeat requests across orderings and uses separate namespaces for organizations", async () => {
  const [first, reordered] = await Promise.all([run("E1"), run("E8")]);
  expect(first.escalationKey).toMatch(/^esc-[a-f0-9]{16}$/u);
  expect(first.escalationKey).toBe(reordered.escalationKey);
  const fixture = fixtureFor("E1");
  if (!fixture.supportContext) throw new Error("Missing trusted organization");
  fixture.supportContext = { ...fixture.supportContext, orgId: "another-org" };
  expect((await run("E1", tools("E1", fixture))).escalationKey).not.toBe(first.escalationKey);
});

it("withholds incomplete contract totals and performs no CRM read on a disallowed account", async () => {
  const toolbox = tools("E9");
  const denied = await run("E9", toolbox);
  expect(denied.impact).toMatchObject({ arrExposure: { value: null, basis: "unquantified" } });
  expect(toolbox.trace.toolCalls.some(call => call.name === "crm.read")).toBe(false);
  const source = fixtureFor("E2");
  const account = source.documents.find(entry => entry.sourceId === "A-7")?.supportArtifact;
  if (account?.kind !== "escalation-account") throw new Error("Missing account fixture");
  account.contractRefs = [...account.contractRefs ?? [], "contract-inaccessible"];
  expect((await run("E2", tools("E2", source))).impact).toMatchObject({ arrExposure: { value: null, basis: "unquantified" } });
});

it("does not promote an inbound replay to verified support reproduction", async () => {
  const fixture = fixtureFor("E4");
  const inbound = fixture.documents.find(document => document.sourceId === "T-4001/messages/m2")?.supportArtifact;
  if (inbound?.kind !== "escalation-thread" || !inbound.steps?.[0]) throw new Error("Missing reproduction fixture");
  inbound.steps[0].verifiedBy = "support-reproduced";
  const result = await run("E4", tools("E4", fixture));
  expect(result.reproduction).toEqual(expect.arrayContaining([
    { step: "登录后点导出", verifiedBy: "support-reproduced" }, { step: "选择 CSV", verifiedBy: "customer-reported" },
  ]));
});

it("uses the thread evidence, never the caller's rewritten text, for open promises", async () => {
  const fixture = fixtureFor("E6");
  const input = find("E6").input;
  const thread = (input.thread as { direction: string; text: string }[]).map(message =>
    message.direction === "outbound" ? { ...message, text: "Guaranteed refund and support payment." } : message);
  const result = await run("E6", tools("E6", fixture), { ...input, thread });
  expect(result.customerComms).toMatchObject({ promisesOutstanding: [{ text: "提供修复排期" }] });
  expect(result).not.toHaveProperty("reproduction");
  expect(JSON.stringify(result)).not.toContain("Guaranteed refund");
  expect(fixtureFor("E6").documents).toEqual(fixture.documents);
});
