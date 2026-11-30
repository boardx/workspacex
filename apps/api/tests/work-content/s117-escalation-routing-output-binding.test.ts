import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { EscalationRoutingCandidateInput, EscalationRoutingCandidateOutput } from "@repo/contracts/escalation-routing-candidate";
import { matchesEscalationRoutingDraft } from "../../src/application/skill/prepare-escalation-routing-trial";

const require = createRequire(import.meta.url);
const { proposeRoute } = require("../../../../skills/work-escalation-routing-candidate/escalation-routing/scripts/route.cjs") as { proposeRoute: (input: unknown) => unknown };
const source = (versionId: string) => ({ versionId, sha256: "a".repeat(64) });
const input = EscalationRoutingCandidateInput.parse({
  syntheticOnly: true, intent: "draft-matter-escalation-route",
  scope: { projectId: "synthetic", matterId: "m1", jurisdiction: "US" },
  classification: { source: source("class"), matterId: "m1", lane: "contract-review", severity: "elevated", anchor: "C1" },
  routeTable: { source: source("table"), jurisdiction: "US", rules: [
    { ruleId: "r1", lane: "contract-review", severity: "elevated", queueRef: "synthetic-review-queue", anchor: "T1", enabled: true },
  ] },
});
const output = EscalationRoutingCandidateOutput.parse(proposeRoute(input));
const artifact = (data: unknown) => {
  const bytes = Buffer.from(JSON.stringify(data));
  return { name: "escalation-route-draft.json", sizeBytes: bytes.length, contentBase64: bytes.toString("base64") };
};

it("accepts the exact method output and rejects plausible unanchored route substitutions", () => {
  expect(matchesEscalationRoutingDraft(input, [artifact(output)])).toBe(true);
  const edited = { ...output, route: { ...output.route, queueRef: "different" } };
  expect(EscalationRoutingCandidateOutput.safeParse(edited).success).toBe(true);
  expect(matchesEscalationRoutingDraft(input, [artifact(edited)])).toBe(false);
});

it("rejects promoted ambiguous routes and disabled rules", () => {
  const caseInput = (enabled: boolean) => ({
    ...input,
    routeTable: { ...input.routeTable, rules: input.routeTable.rules.map(item => ({ ...item, enabled })) },
  });
  const disabled = caseInput(false);
  const duplicateMatch = { ...input, routeTable: { ...input.routeTable, rules: [
    ...input.routeTable.rules, { ...input.routeTable.rules[0]!, ruleId: "r2" },
  ] } };
  for (const scenario of [disabled, duplicateMatch]) {
    expect(matchesEscalationRoutingDraft(scenario, [artifact(proposeRoute(scenario))])).toBe(true);
    expect(matchesEscalationRoutingDraft(scenario, [artifact(output)])).toBe(false);
  }
});

it("rejects modified source, anchor, extras, incorrect name or size", () => {
  const good = artifact(output);
  expect(matchesEscalationRoutingDraft(input, [artifact({ ...output, evidence: { ...output.evidence, routeTable: source("other") } })])).toBe(false);
  expect(matchesEscalationRoutingDraft(input, [artifact({ ...output, classificationAnchor: "other" })])).toBe(false);
  expect(matchesEscalationRoutingDraft(input, [{ ...good, name: "route-sent.json" }])).toBe(false);
  expect(matchesEscalationRoutingDraft(input, [{ ...good, sizeBytes: good.sizeBytes + 1 }])).toBe(false);
  expect(matchesEscalationRoutingDraft(input, [good, good])).toBe(false);
});

it("accepts only the blocked draft with no route when jurisdiction mismatches", () => {
  const mismatch = { ...input, scope: { ...input.scope, jurisdiction: "CN" as const } };
  expect(matchesEscalationRoutingDraft(mismatch, [artifact(proposeRoute(mismatch))])).toBe(true);
  expect(matchesEscalationRoutingDraft(mismatch, [artifact(output)])).toBe(false);
});
