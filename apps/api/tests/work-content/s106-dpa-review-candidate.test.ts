import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { DpaReviewCandidateInput, DpaReviewCandidateOutput } from "@repo/contracts/dpa-review-candidate";

const require = createRequire(import.meta.url);
const script = "../../../../skills/work-dpa-review-candidate/dpa-review/scripts/compare.cjs";
const { compare } = require(script) as { compare: (input: unknown) => unknown };
const a = { flowId: "records", receivingRegion: "US", retentionDays: 0, deletionRecord: true, anchor: { blockId: "L10", quote: "US, 0 days; retain deletion record." } };
const b = { flowId: "events", receivingRegion: "CA", retentionDays: null, deletionRecord: false, anchor: { blockId: "L20", quote: "CA; deletion record not provided." } };
const agreement = { source: { versionId: "agreement-1", sha256: "a".repeat(64) }, flows: [a, b] };
const checklist = {
  source: { versionId: "checklist-1", sha256: "b".repeat(64) }, jurisdiction: "US",
  flows: [
    { flowId: "records", allowedReceivingRegions: ["US"], maxRetentionDays: 0, requireDeletionRecord: true },
    { flowId: "events", allowedReceivingRegions: ["US"], maxRetentionDays: 14, requireDeletionRecord: true },
    { flowId: "exports", allowedReceivingRegions: ["US", "CA"], maxRetentionDays: 10, requireDeletionRecord: false },
  ],
};
const fixture = { syntheticOnly: true, intent: "compare-dpa-processing-controls", scope: { projectId: "synthetic-p", jurisdiction: "US" }, agreement, checklist };
const run = (changes = {}) => DpaReviewCandidateOutput.parse(compare(DpaReviewCandidateInput.parse({ ...fixture, ...changes })));

it("uses the exact method included in the generated install pack", () => {
  const { skills: [skill] } = JSON.parse(readFileSync(new URL("../../../../skills/starter-packs/work-dpa-review/0.1.0.json", import.meta.url), "utf8"));
  expect(skill.semanticVersion).toBe("0.1.0");
  const code = skill.files.find(({ path }: { path: string }) => path === "scripts/compare.cjs");
  expect(Buffer.from(code.contentBase64, "base64")).toEqual(readFileSync(require.resolve(script)));
});

it("separates an explicit zero from unknown duration and checks all supplied controls", () => {
  expect(run()).toMatchObject({
    summary: "pending-review",
    processingMatrix: [
      { coverage: "declared", controls: { receivingRegion: "matches", retention: "matches", deletionRecord: "matches" }, anchors: [a.anchor] },
      { coverage: "declared", controls: { receivingRegion: "deviation", retention: "unknown", deletionRecord: "deviation" }, anchors: [b.anchor] },
      { coverage: "missing", controls: { receivingRegion: "unknown", retention: "unknown", deletionRecord: "unknown" }, anchors: [] },
    ],
    unknownFlowIds: ["events", "exports"], riskFlags: ["processing-unknown", "checklist-deviation"],
    evidence: { agreement: agreement.source, checklist: checklist.source }, humanDecisionRequired: true,
  });
});

it("retains conflict anchors and reports flows outside checklist coverage", () => {
  const opposite = { ...a, retentionDays: 1, anchor: { blockId: "L15", quote: "One day." } };
  const outside = { ...a, flowId: "unexpected", anchor: { blockId: "L30", quote: "Unmapped processing." } };
  const result = run({ agreement: { ...agreement, flows: [a, opposite, b, outside] } });
  expect(result.processingMatrix[0]).toMatchObject({ coverage: "conflicting", anchors: [a.anchor, opposite.anchor] });
  expect(result.outsideChecklistFlowIds).toEqual(["unexpected"]);
});

it("distinguishes a retention overrun and a deletion record that the checklist does not require", () => {
  const exported = { ...a, flowId: "exports", retentionDays: 11, deletionRecord: null };
  expect(run({ agreement: { ...agreement, flows: [a, b, exported] } }).processingMatrix[2]).toMatchObject({
    coverage: "declared", controls: { receivingRegion: "matches", retention: "deviation", deletionRecord: "not-required" },
  });
});

it("suppresses anchors under wrong overlay and refuses duplicated checklist flows", () => {
  const blocked = run({ scope: { ...fixture.scope, jurisdiction: "CN" } });
  expect(blocked).toMatchObject({ summary: "blocked-overlay", recommendedActions: ["select-matching-checklist"], outsideChecklistFlowIds: [] });
  expect(blocked.processingMatrix.every(row => row.coverage === "overlay-mismatch" && row.anchors.length === 0)).toBe(true);
  expect(() => run({ checklist: { ...checklist, flows: [checklist.flows[0]!, checklist.flows[0]!] } }))
    .toThrow("S106_DUPLICATE_FLOW_REQUIREMENT");
});
