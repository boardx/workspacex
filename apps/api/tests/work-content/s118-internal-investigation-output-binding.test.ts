import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { InternalInvestigationCandidateInput, InternalInvestigationCandidateOutput } from "@repo/contracts/internal-investigation-candidate";
import { matchesInternalInvestigationDraft } from "../../src/application/skill/prepare-internal-investigation-trial";

const require = createRequire(import.meta.url);
const { organize } = require("../../../../skills/work-internal-investigation-candidate/internal-investigation/scripts/organize.cjs") as { organize: (input: unknown) => unknown };
const source = (versionId: string) => ({ versionId, sha256: "a".repeat(64) });
const input = InternalInvestigationCandidateInput.parse({
  syntheticOnly: true, intent: "organize-investigation-evidence",
  scope: { projectId: "synthetic", jurisdiction: "US", investigationId: "case" },
  plan: { source: source("plan"), investigationId: "case", jurisdiction: "US", issues: [{ issueId: "i", label: "Synthetic issue" }] },
  evidenceIndex: { source: source("index"), entries: [
    { issueId: "i", source: source("one"), originRef: "same", anchor: "L1", relation: "supports", custody: "documented" },
    { issueId: "i", source: source("two"), originRef: "same", anchor: "L2", relation: "supports", custody: "documented" },
    { issueId: "i", source: source("three"), originRef: "unknown", anchor: "L3", relation: "contradicts", custody: "unverified" },
  ] },
});
const output = InternalInvestigationCandidateOutput.parse(organize(input));
const artifact = (data: unknown) => {
  const bytes = Buffer.from(JSON.stringify(data));
  return { name: "investigation-evidence-draft.json", sizeBytes: bytes.length, contentBase64: bytes.toString("base64") };
};

it("accepts the exact method output and rejects a shape-valid invented independent origin", () => {
  expect(matchesInternalInvestigationDraft(input, [artifact(output)])).toBe(true);
  expect(output.matrix[0]).toMatchObject({ originCounts: { supporting: 1, contradicting: 0 } });
  const fake = structuredClone(output);
  fake.matrix[0]!.originCounts.supporting += 1;
  expect(InternalInvestigationCandidateOutput.safeParse(fake).success).toBe(true);
  expect(matchesInternalInvestigationDraft(input, [artifact(fake)])).toBe(false);
});

it("refuses custody promotion even with preserved anchors and a different actual source", () => {
  const altered = structuredClone(output);
  altered.matrix[0]!.eligible.push({ ...input.evidenceIndex.entries[2]!, custody: "documented" });
  altered.matrix[0]!.excludedUnverified = [];
  altered.matrix[0]!.status = "mixed";
  altered.matrix[0]!.originCounts.contradicting = 1;
  altered.recommendedActions = ["review-competing-evidence"];
  expect(InternalInvestigationCandidateOutput.safeParse(altered).success).toBe(true);
  expect(matchesInternalInvestigationDraft(input, [artifact(altered)])).toBe(false);
  expect(matchesInternalInvestigationDraft(input, [artifact({ ...output, sourceRefs: { ...output.sourceRefs, plan: source("other") } })])).toBe(false);
});

it("requires the exact named single draft and actual byte count", () => {
  const good = artifact(output);
  expect(matchesInternalInvestigationDraft(input, [{ ...good, name: "final-investigation.json" }])).toBe(false);
  expect(matchesInternalInvestigationDraft(input, [{ ...good, sizeBytes: good.sizeBytes + 1 }])).toBe(false);
  expect(matchesInternalInvestigationDraft(input, [good, good])).toBe(false);
});

it("withholds evidence under a jurisdiction mismatch", () => {
  const mismatch = { ...input, scope: { ...input.scope, jurisdiction: "CN" as const } };
  expect(matchesInternalInvestigationDraft(mismatch, [artifact(organize(mismatch))])).toBe(true);
  expect(matchesInternalInvestigationDraft(mismatch, [artifact(output)])).toBe(false);
});
