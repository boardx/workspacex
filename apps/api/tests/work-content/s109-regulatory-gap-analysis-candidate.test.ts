import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { RegulatoryGapAnalysisCandidateInput, RegulatoryGapAnalysisCandidateOutput } from "@repo/contracts/regulatory-gap-analysis-candidate";

const require = createRequire(import.meta.url);
const script = "../../../../skills/work-regulatory-gap-analysis-candidate/regulatory-gap-analysis/scripts/compare.cjs";
const { compare } = require(script) as { compare: (input: unknown) => unknown };
const source = (versionId: string) => ({ versionId, sha256: "a".repeat(64) });
const requirement = (requirementId: string, controlId: string, effectiveFrom = "2026-11-01") => ({ requirementId, controlId, effectiveFrom });
const observation = (controlId: string, anchor: string, state: string, observedOn = "2026-11-29") =>
  ({ controlId, anchor, state, observedOn, source: source(anchor) });
const logged = observation("logging", "R1", "implemented");
const gap = observation("reporting", "R2", "not-implemented");
const stale = observation("evidence", "R3", "implemented", "2026-10-30");
const future = observation("evidence", "R4", "implemented", "2026-12-01");
const checklist = { source: source("checklist-v1"), jurisdiction: "US", requirements: [
  requirement("REQ-L", "logging"), requirement("REQ-R", "reporting"), requirement("REQ-E", "evidence"), requirement("REQ-F", "follow-up", "2026-12-05"),
] };
const controlRegister = { source: source("register-v1"), observations: [logged, gap, stale, future] };
const fixture = { syntheticOnly: true, intent: "compare-controls-to-supplied-requirements", scope: { projectId: "synthetic-p", jurisdiction: "US", asOf: "2026-11-30" }, checklist, controlRegister };
const run = (changes = {}) => RegulatoryGapAnalysisCandidateOutput.parse(compare(RegulatoryGapAnalysisCandidateInput.parse({ ...fixture, ...changes })));

it("packages the exact executable used by the component", () => {
  const { skills: [skill] } = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-regulatory-gap-analysis/0.1.0.json", import.meta.url), "utf8"));
  expect(skill.semanticVersion).toBe("0.1.0");
  const code = skill.files.find(({ path }: { path: string }) => path === "scripts/compare.cjs");
  expect(Buffer.from(code.contentBase64, "base64")).toEqual(readFileSync(require.resolve(script)));
});

it("distinguishes documented controls, acknowledged gaps, out-of-window evidence and future requirements", () => {
  expect(run()).toMatchObject({
    summary: "pending-human-review",
    evidence: { checklist: checklist.source, controlRegister: controlRegister.source },
    matrix: [
      { requirementId: "REQ-L", status: "documented-control", findings: [logged] },
      { requirementId: "REQ-R", status: "identified-gap", findings: [gap] },
      { requirementId: "REQ-E", status: "missing-evidence", observedOn: null, findings: [] },
      { requirementId: "REQ-F", status: "scheduled-requirement", observedOn: null, findings: [] },
    ],
    unknownRequirementIds: ["REQ-E"], humanDecisionRequired: true,
    recommendedActions: ["collect-current-evidence", "review-identified-control-gaps", "review-upcoming-requirements"],
  });
});

it("keeps contradictory findings at the latest eligible date with their references", () => {
  const opposite = observation("logging", "R5", "not-implemented");
  const older = observation("logging", "R6", "implemented", "2026-11-12");
  const result = run({ controlRegister: { ...controlRegister, observations: [logged, older, opposite] } });
  expect(result.matrix[0]).toMatchObject({ status: "conflicting-evidence", findings: [logged, opposite] });
});

it("does not let an earlier positive finding substitute for current unknown evidence", () => {
  const unknown = observation("logging", "R7", "unknown", "2026-11-30");
  const result = run({ controlRegister: { ...controlRegister, observations: [logged, unknown] } });
  expect(result.matrix[0]).toMatchObject({ status: "missing-evidence", observedOn: "2026-11-30", findings: [unknown] });
});

it("uses the jurisdiction overlay and rejects duplicate requirements", () => {
  const blocked = run({ scope: { ...fixture.scope, jurisdiction: "CN" } });
  expect(blocked).toMatchObject({ summary: "blocked-overlay", recommendedActions: ["select-matching-checklist"] });
  expect(blocked.matrix.every(item => item.status === "blocked-overlay" && item.findings.length === 0)).toBe(true);
  expect(() => run({ checklist: { ...checklist, requirements: [checklist.requirements[0]!, checklist.requirements[0]!] } }))
    .toThrow("S109_DUPLICATE_REQUIREMENT_ID");
});
