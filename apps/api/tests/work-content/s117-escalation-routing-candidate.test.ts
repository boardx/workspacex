import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { EscalationRoutingCandidateInput, EscalationRoutingCandidateOutput } from "@repo/contracts/escalation-routing-candidate";

const require = createRequire(import.meta.url);
const script = "../../../../skills/work-escalation-routing-candidate/escalation-routing/scripts/route.cjs";
const { proposeRoute } = require(script) as { proposeRoute: (input: unknown) => unknown };
const source = (versionId: string) => ({ versionId, sha256: "a".repeat(64) });
const match = { ruleId: "r1", lane: "contract-review", severity: "elevated", queueRef: "synthetic-contract", anchor: "R1", enabled: true };
const other = { ...match, ruleId: "r2", severity: "routine", queueRef: "synthetic-general", anchor: "R2" };
const classification = { source: source("class"), matterId: "m1", lane: "contract-review", severity: "elevated", anchor: "C1" };
const routeTable = { source: source("routes"), jurisdiction: "US", rules: [match, other] };
const fixture = { syntheticOnly: true, intent: "draft-matter-escalation-route", scope: { projectId: "synthetic", matterId: "m1", jurisdiction: "US" }, classification, routeTable };
const run = (changes = {}) => EscalationRoutingCandidateOutput.parse(proposeRoute(EscalationRoutingCandidateInput.parse({ ...fixture, ...changes })));

it("matches the exact executable installed by the package", () => {
  const { skills: [skill] } = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-escalation-routing/0.1.0.json", import.meta.url), "utf8"));
  expect(skill.semanticVersion).toBe("0.1.0");
  const code = skill.files.find(({ path }: { path: string }) => path === "scripts/route.cjs");
  expect(Buffer.from(code.contentBase64, "base64")).toEqual(readFileSync(require.resolve(script)));
});

it("proposes only the explicit enabled lane and severity match and preserves source anchors", () => {
  expect(run()).toMatchObject({
    summary: "proposed-for-human-review",
    evidence: { classification: classification.source, routeTable: routeTable.source },
    classificationAnchor: "C1",
    route: { status: "candidate-found", queueRef: match.queueRef, matchingRuleIds: [match.ruleId], selectedRuleAnchor: match.anchor },
    recommendedActions: ["review-proposed-route"], humanDecisionRequired: true,
  });
});

it("preserves unknown severity or lane without choosing a default route", () => {
  const held = run({ classification: { ...classification, lane: null, severity: null } });
  expect(held).toMatchObject({
    summary: "needs-information", route: { status: "classification-unknown", queueRef: null, matchingRuleIds: [] },
    unknowns: ["lane", "severity"], recommendedActions: ["confirm-classification"],
  });
});

it("separates disabled, absent and conflicting rule matches", () => {
  expect(run({ routeTable: { ...routeTable, rules: [{ ...match, enabled: false }, other] } }).route)
    .toMatchObject({ status: "disabled", queueRef: null });
  expect(run({ routeTable: { ...routeTable, rules: [other] } }).route)
    .toMatchObject({ status: "no-match", queueRef: null });
  expect(run({ routeTable: { ...routeTable, rules: [match, { ...match, ruleId: "r3", queueRef: "alternative" }] } }).route)
    .toMatchObject({ status: "ambiguous", queueRef: null, matchingRuleIds: ["r1", "r3"], selectedRuleAnchor: null });
});

it("blocks mismatched overlays and refuses duplicate rules or a different matter", () => {
  expect(run({ scope: { ...fixture.scope, jurisdiction: "CN" } })).toMatchObject({
    summary: "blocked-overlay", classificationAnchor: null, route: { status: "blocked-overlay", queueRef: null, matchingRuleIds: [] },
  });
  expect(() => run({ routeTable: { ...routeTable, rules: [match, match] } })).toThrow("S117_DUPLICATE_RULE_ID");
  expect(() => run({ classification: { ...classification, matterId: "other" } })).toThrow("S117_MATTER_MISMATCH");
});
