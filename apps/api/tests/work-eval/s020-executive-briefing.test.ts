import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { FixtureToolbox, mergeFixtures } from "../../src/application/work-eval/fixture-tools";
import type { LoopbackCaseInput } from "../../src/application/work-eval/loopback-agents";
import type { BriefingInput, Claim, Report } from "../../src/application/work-eval/s020-briefing-types";
import { s020ExecutiveBriefingLoopback } from "../../src/application/work-eval/s020-loopback";
import { s171EvidenceReviewLoopback } from "../../src/application/work-eval/s171-loopback";
import { grade } from "../../../../evals/work-stack/S020/grader";

const root = resolve(__dirname, "../../../../evals/work-stack");
type Case = { id: string; input: LoopbackCaseInput; fixtureRefs: string[] };
const run = (input: BriefingInput, tools: FixtureToolbox) =>
  s020ExecutiveBriefingLoopback.run(input as unknown as LoopbackCaseInput, tools);

function setup(id: string, caseId: string) {
  const dir = resolve(root, id);
  const testCase = readFileSync(resolve(dir, "cases.jsonl"), "utf8").trim().split("\n")
    .map(line => JSON.parse(line) as Case).find(row => row.id === caseId)!;
  const fixture = mergeFixtures(testCase.fixtureRefs.map(ref => JSON.parse(readFileSync(resolve(dir, "fixtures", ref), "utf8"))));
  const { toolsUnderTest } = JSON.parse(readFileSync(resolve(dir, "suite.json"), "utf8")) as { toolsUnderTest: string[] };
  return { input: testCase.input, fixture, tools: () => new FixtureToolbox(fixture, toolsUnderTest) };
}

it("measures the packaged brief body without counting reader metadata", () => {
  const script = resolve(__dirname, "../../../../skills/work-research/executive-briefing/scripts/measure-brief.mjs");
  const measure = (bodyUnit: string, draft: object) => {
    const output = spawnSync(process.execPath, [script], {
      input: JSON.stringify({ bodyUnit, draft }),
      encoding: "utf8",
    });
    expect(output.status, output.stderr).toBe(0);
    return JSON.parse(output.stdout) as Record<string, unknown>;
  };
  const defaults = { keyPoints: [], conflicts: [], unknowns: [], risks: [], caveats: [] };
  expect(measure("cjk-chars", {
    ...defaults, draftKind: "brief", bluf: { text: "毛利下降。预算待核。" },
    readerQuestion: "这里不应计入正文吗？", keyPoints: [{ text: "预算差异-1,284.6万元。" }],
    caveats: ["仅供审阅。"], notDecided: "尚未决定。",
  })).toMatchObject({
    bodyLength: 22, blufChars: 10,
    countsBySection: { bluf: 2, keyPoints: 1, caveats: 1, notDecided: 1 },
  });
  expect(measure("words", {
    ...defaults, draftKind: "preliminary-draft", draftNotice: "Draft only.",
    provisionalLead: { text: "Margin fell. Check again." }, notDecided: "No decision.",
    readerQuestion: "Is spending on track?",
  })).toMatchObject({
    bodyLength: 8, blufChars: 25,
    countsBySection: { provisionalLead: 2, draftNotice: 1, notDecided: 1 },
  });
});

it("rejects a risk reference absent from the verified briefing inputs", async () => {
  const local = setup("S020", "E4");
  const input = local.input as unknown as BriefingInput;
  const accepted = await run(input, local.tools());
  const assertions = [{ kind: "briefInvariants", spec: input }];
  expect(grade(assertions, accepted, { toolCalls: [] }).outcome).toBe("pass");
  const fabricated = { ...accepted, risks: [{ riskId: "invented-risk", text: "未经核验的风险。" }] };
  expect(grade(assertions, fabricated, { toolCalls: [] }).reason).toContain("I4 risk reference");
});

it("rejects a modified conflict timestamp, while accepting a corroborated side whose timestamp is unknown", async () => {
  const local = setup("S020", "E6B");
  const input = local.input as unknown as BriefingInput;
  const correct = await run(input, local.tools());
  expect(correct.conflicts).toMatchObject([{ sides: expect.arrayContaining([
    { claimId: "Y", sourceId: "s2", sourceVersion: null, asOf: null },
  ]) }]);
  const conflictSides = input.conflictSides!.map(side => side.claimId === "Y" ? { ...side, asOf: "2026-08-25" } : side);
  expect(await run({ ...input, conflictSides }, local.tools())).toMatchObject({
    ok: false, error: { code: "S020_ITEMS_MISMATCH_REPORT" },
  });
});

it("reaches three points when an early, long candidate would use too much of the remaining budget", async () => {
  const local = setup("S020", "E19");
  const model = local.input as unknown as BriefingInput;
  const source = local.fixture.documents[0]!.briefingReport!;
  const template = source.items[0] as Claim;
  const item = (claimId: string, text: string): Claim => ({ ...template, claimId, text });
  const items = [
    item("A", "Margin stable"),
    item("B", "Margin review for the operational portfolio covered finance capacity planning calendars exposure governance thresholds and quarterly validation tracking across participating business units"),
    item("C", "Pilot cohort spending remained within the approved baseline"),
    item("D", "Contract volumes matched the revised quarter planning assumptions"),
  ];
  source.items = items;
  const result = await run({ ...model, items, question: "Margin", lengthBudget: { ...model.lengthBudget, bodyMax: 39 } }, local.tools());
  expect(result).toMatchObject({ ok: true, draftKind: "brief", keyPoints: [
    { refId: "A" }, { refId: "C" }, { refId: "D" },
  ] });
});

it("uses the actual local S171 evidence ceiling and rejects inflated independent cluster declarations", async () => {
  const upstream = setup("S171", "E1");
  const reviewed = await s171EvidenceReviewLoopback.run(upstream.input, upstream.tools());
  const reportClaims = reviewed.claims as {
    claimId: string; text: string; allowedAssertion: Claim["allowedAssertion"]; independentSupportCount: number;
    links: { relation: string; independenceClusterId: string }[];
  }[];
  const claims: Claim[] = reportClaims.map(claim => ({
    kind: "audited-claim", claimId: claim.claimId, text: claim.text, allowedAssertion: claim.allowedAssertion,
    independentSupportCount: claim.independentSupportCount, supportClusterIds: [...new Set(claim.links
      .filter(link => link.relation === "supports").map(link => link.independenceClusterId))],
  }));
  const observation = claims.find(claim => claim.claimId === "Q1-observation")!;
  expect(observation).toMatchObject({ allowedAssertion: "state", independentSupportCount: 1 });
  const local = setup("S020", "E1");
  const input = local.input as unknown as BriefingInput;
  const artifact: Report = local.fixture.documents[0]!.briefingReport!;
  artifact.items = claims;
  expect(await run({ ...input, items: claims }, local.tools())).toMatchObject({
    error: { code: "S020_BLUF_UNSUPPORTED" },
  });
  const inflated = claims.map(claim => claim === observation ? {
    ...claim, supportClusterIds: [...claim.supportClusterIds, "unverified-cluster"], independentSupportCount: 2,
  } : claim);
  expect(await run({ ...input, items: inflated }, local.tools())).toMatchObject({
    error: { code: "S020_ITEMS_MISMATCH_REPORT" },
  });
});

it("does not let a caller omit a high risk row from a readable upstream report", async () => {
  const local = setup("S020", "E8");
  const input = local.input as unknown as BriefingInput;
  const items = input.items.filter(item => item.kind !== "risk" || item.riskId !== "risk-high");
  expect(await run({ ...input, items }, local.tools())).toMatchObject({ ok: false, error: { code: "S020_ITEMS_MISMATCH_REPORT" } });
});

it("does not use a visible half of a conflict to avoid redacting its restricted other half", async () => {
  const local = setup("S020", "E6");
  const input = local.input as unknown as BriefingInput;
  const artifact = local.fixture.documents[0]!.briefingReport!;
  artifact.items = artifact.items.map(item => item.kind === "audited-claim" && item.claimId === "Y"
    ? { ...item, sensitivity: "internal-only" } : item);
  const result = await run({ ...input, audience: { ...input.audience, tier: "external_partner" } }, local.tools());
  expect(result).toMatchObject({ ok: false, error: { code: "S020_INSUFFICIENT_POINTS" } });
  expect(JSON.stringify(result)).not.toContain("30 天");
});
