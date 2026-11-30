import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { MatterUpdateCandidateInput, MatterUpdateCandidateOutput } from "@repo/contracts/matter-update-candidate";
import { matchesMatterUpdateDraft } from "../../src/application/skill/prepare-matter-update-trial";

const require = createRequire(import.meta.url);
const { draftUpdate } = require("../../../../skills/work-matter-update-candidate/matter-update/scripts/update.cjs") as { draftUpdate: (input: unknown) => unknown };
const source = (versionId: string) => ({ versionId, sha256: "a".repeat(64) });
const input = MatterUpdateCandidateInput.parse({
  syntheticOnly: true, intent: "prepare-matter-status-update",
  scope: { projectId: "synthetic", matterId: "m1", jurisdiction: "US" },
  baseline: { source: source("base"), matterId: "m1", jurisdiction: "US", observedOn: "2026-10-01",
    stage: { value: "intake", anchor: "L1" }, blockers: [{ blockerId: "owner", state: "open", anchor: "A1" }] },
  current: { source: source("current"), matterId: "m1", jurisdiction: "US", observedOn: "2026-10-31",
    stage: { value: "review", anchor: "L2" }, blockers: [] },
});
const output = MatterUpdateCandidateOutput.parse(draftUpdate(input));
const artifact = (data: unknown) => {
  const bytes = Buffer.from(JSON.stringify(data));
  return { name: "matter-status-update.json", sizeBytes: bytes.length, contentBase64: bytes.toString("base64") };
};

it("accepts the exact method output and rejects a shape-valid invented clearance", () => {
  expect(matchesMatterUpdateDraft(input, [artifact(output)])).toBe(true);
  expect(output.blockerUpdates[0]).toMatchObject({ status: "no-current-evidence", current: null });
  const edited = structuredClone(output);
  edited.blockerUpdates[0]!.status = "changed";
  edited.blockerUpdates[0]!.current = { blockerId: "owner", state: "cleared", anchor: "fake" };
  edited.validation.allBlockersEvidenced = true;
  edited.riskFlags = [];
  edited.recommendedActions = [];
  expect(MatterUpdateCandidateOutput.safeParse(edited).success).toBe(true);
  expect(matchesMatterUpdateDraft(input, [artifact(edited)])).toBe(false);
});

it("rejects changed source version or replaced stage anchor", () => {
  const changedEvidence = { ...output, evidence: { ...output.evidence, current: source("other") } };
  expect(matchesMatterUpdateDraft(input, [artifact(changedEvidence)])).toBe(false);
  const changedStage = structuredClone(output);
  changedStage.stage.current!.anchor = "untrusted";
  expect(matchesMatterUpdateDraft(input, [artifact(changedStage)])).toBe(false);
});

it("requires one exact named artifact with accurate bytes", () => {
  const good = artifact(output);
  expect(matchesMatterUpdateDraft(input, [{ ...good, name: "sent-update.json" }])).toBe(false);
  expect(matchesMatterUpdateDraft(input, [{ ...good, sizeBytes: good.sizeBytes + 1 }])).toBe(false);
  expect(matchesMatterUpdateDraft(input, [good, good])).toBe(false);
});

it("requires a withheld overlay result and no draft state from another jurisdiction", () => {
  const mismatch = { ...input, scope: { ...input.scope, jurisdiction: "CN" as const } };
  expect(matchesMatterUpdateDraft(mismatch, [artifact(draftUpdate(mismatch))])).toBe(true);
  expect(matchesMatterUpdateDraft(mismatch, [artifact(output)])).toBe(false);
});
