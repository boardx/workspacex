import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { MatterUpdateCandidateInput, MatterUpdateCandidateOutput } from "@repo/contracts/matter-update-candidate";

const require = createRequire(import.meta.url);
const script = "../../../../skills/work-matter-update-candidate/matter-update/scripts/update.cjs";
const { draftUpdate } = require(script) as { draftUpdate: (input: unknown) => unknown };
const source = (versionId: string) => ({ versionId, sha256: "a".repeat(64) });
const blocker = (blockerId: string, state: string, anchor = `${blockerId}-row`) => ({ blockerId, state, anchor });
const open = blocker("approval", "open"), cleared = blocker("approval", "cleared", "approval-close");
const missing = blocker("owner", "open"), newer = blocker("date-check", "open");
const baseline = { source: source("baseline-v1"), matterId: "m1", jurisdiction: "US", observedOn: "2026-11-01", stage: { value: "intake", anchor: "stage-old" }, blockers: [open, missing] };
const current = { ...baseline, source: source("current-v1"), observedOn: "2026-11-30", stage: { value: "review", anchor: "stage-current" }, blockers: [cleared, newer] };
const fixture = { syntheticOnly: true, intent: "prepare-matter-status-update", scope: { projectId: "synthetic", matterId: "m1", jurisdiction: "US" }, baseline, current };
const run = (changes = {}) => MatterUpdateCandidateOutput.parse(draftUpdate(MatterUpdateCandidateInput.parse({ ...fixture, ...changes })));

it("uses the exact script in the immutable candidate package", () => {
  const { skills: [skill] } = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-matter-update/0.1.0.json", import.meta.url), "utf8"));
  expect(skill.semanticVersion).toBe("0.1.0");
  const code = skill.files.find(({ path }: { path: string }) => path === "scripts/update.cjs");
  expect(Buffer.from(code.contentBase64, "base64")).toEqual(readFileSync(require.resolve(script)));
});

it("distinguishes explicit clearance from missing blocker evidence and cites stage changes", () => {
  expect(run()).toMatchObject({
    summary: "draft-for-human-review",
    evidence: { baseline: baseline.source, current: current.source },
    stage: { status: "changed", baseline: baseline.stage, current: current.stage },
    blockerUpdates: [
      { blockerId: "approval", status: "changed", baseline: open, current: cleared },
      { blockerId: "date-check", status: "newly-observed", baseline: null, current: newer },
      { blockerId: "owner", status: "no-current-evidence", baseline: missing, current: null },
    ],
    riskFlags: ["blocker-evidence-gap", "open-blocker"],
    humanDecisionRequired: true,
  });
});

it("does not carry a baseline stage or unknown blocker state forward", () => {
  const unknown = blocker("approval", "unknown");
  expect(run({ current: { ...current, stage: null, blockers: [unknown] } })).toMatchObject({
    stage: { status: "current-unknown", current: null },
    blockerUpdates: [{ status: "current-unknown", current: unknown }, { status: "no-current-evidence", current: null }],
    recommendedActions: ["confirm-current-stage", "reconcile-missing-blocker-evidence"],
    validation: { currentStageEvidenced: false, allBlockersEvidenced: false },
  });
});

it("distinguishes no baseline from a verified unchanged current stage", () => {
  expect(run({ baseline: { ...baseline, stage: null } }).stage.status).toBe("baseline-unknown");
  expect(run({ current: { ...current, stage: { ...baseline.stage, anchor: "moved" } } }).stage.status).toBe("unchanged");
});

it("blocks mismatched scope and rejects duplicate, foreign or out-of-order snapshots", () => {
  expect(run({ scope: { ...fixture.scope, jurisdiction: "CN" } })).toMatchObject({
    summary: "blocked-overlay", stage: { status: "blocked-overlay", baseline: null, current: null }, blockerUpdates: [],
  });
  expect(() => run({ current: { ...current, blockers: [cleared, cleared] } })).toThrow("S115_DUPLICATE_BLOCKER_ID");
  expect(() => run({ current: { ...current, matterId: "other" } })).toThrow("S115_INVALID_MATTER_SNAPSHOT_PAIR");
  expect(() => run({ current: { ...current, observedOn: baseline.observedOn } })).toThrow("S115_INVALID_MATTER_SNAPSHOT_PAIR");
});
