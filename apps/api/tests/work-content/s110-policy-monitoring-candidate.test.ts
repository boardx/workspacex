import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { PolicyMonitoringCandidateInput, PolicyMonitoringCandidateOutput } from "@repo/contracts/policy-monitoring-candidate";

const require = createRequire(import.meta.url);
const script = "../../../../skills/work-policy-monitoring-candidate/policy-monitoring/scripts/compare.cjs";
const { compare } = require(script) as { compare: (input: unknown) => unknown };
const source = (versionId: string) => ({ versionId, sha256: "a".repeat(64) });
const section = (sectionId: string, controlIds: string[] | null, changes = {}) => ({
  sectionId, textSha256: "b".repeat(64), anchor: `${sectionId}-old`, controlIds, ...changes,
});
const old = section("change", ["control-a"]);
const updated = section("change", ["control-b"], { anchor: "change-new", textSha256: "c".repeat(64) });
const removed = section("removed", ["control-r"]);
const added = section("added", null);
const steady = section("steady", ["control-z", "control-y"]);
const baseline = { source: source("baseline-v1"), policyId: "policy-id", jurisdiction: "US", revisedOn: "2026-11-01", inventoryComplete: true, sections: [steady, old, removed] };
const current = { ...baseline, source: source("current-v1"), revisedOn: "2026-11-30", sections: [updated, added, { ...steady, anchor: "steady-moved", controlIds: ["control-y", "control-z"] }] };
const fixture = { syntheticOnly: true, intent: "compare-internal-policy-revisions", scope: { projectId: "synthetic-p", jurisdiction: "US", policyId: "policy-id" }, baseline, current };
const run = (changes = {}) => PolicyMonitoringCandidateOutput.parse(compare(PolicyMonitoringCandidateInput.parse({ ...fixture, ...changes })));

it("matches the exact build artifact", () => {
  const { skills: [skill] } = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-policy-monitoring/0.1.0.json", import.meta.url), "utf8"));
  expect(skill.semanticVersion).toBe("0.1.0");
  const code = skill.files.find(({ path }: { path: string }) => path === "scripts/compare.cjs");
  expect(Buffer.from(code.contentBase64, "base64")).toEqual(readFileSync(require.resolve(script)));
});

it("separates text and control changes, preserves anchors and lists review candidates from both revisions", () => {
  expect(run()).toMatchObject({
    summary: "pending-human-review",
    changes: [
      { sectionId: "added", status: "added-to-revision", before: null, after: added },
      { sectionId: "change", status: "changed", changedFields: ["text", "control-links"], before: old, after: updated },
      { sectionId: "removed", status: "absent-from-revision", before: removed, after: null },
    ],
    controlsToReview: ["control-a", "control-b", "control-r"],
    unknownControlLinkSectionIds: ["added"],
    evidence: { baseline: baseline.source, current: current.source },
    humanDecisionRequired: true,
  });
});

it("preserves unknown presence when either inventory is incomplete", () => {
  const outcome = run({ baseline: { ...baseline, inventoryComplete: false }, current: { ...current, inventoryComplete: false } });
  expect(outcome.changes.map(row => row.status)).toEqual(["presence-unknown", "changed", "presence-unknown"]);
  expect(outcome.validation.inventoryComplete).toBe(false);
  expect(outcome.recommendedActions).toContain("verify-section-inventory");
});

it("distinguishes an explicit empty link list from unknown links", () => {
  const outcome = run({ baseline: { ...baseline, sections: [section("known", [])] }, current: { ...current, sections: [section("known", null)] } });
  expect(outcome.changes).toEqual([expect.objectContaining({ sectionId: "known", status: "changed", changedFields: ["control-links"] })]);
  expect(outcome.unknownControlLinkSectionIds).toEqual(["known"]);
  expect(outcome.controlsToReview).toEqual([]);
});

it("blocks mismatched overlays and rejects duplicate, foreign or unordered revisions", () => {
  expect(run({ current: { ...current, jurisdiction: "CN" } })).toMatchObject({
    summary: "blocked-overlay", changes: [], controlsToReview: [], recommendedActions: ["select-matching-revisions"],
  });
  expect(() => run({ current: { ...current, policyId: "other" } })).toThrow("S110_INVALID_POLICY_REVISION_PAIR");
  expect(() => run({ current: { ...current, revisedOn: baseline.revisedOn } })).toThrow("S110_INVALID_POLICY_REVISION_PAIR");
  expect(() => run({ current: { ...current, sections: [updated, updated] } })).toThrow("S110_DUPLICATE_SECTION_ID");
});
