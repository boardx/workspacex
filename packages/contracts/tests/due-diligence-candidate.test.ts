import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { z } from "zod";
import { DueDiligenceCandidateInput, DueDiligenceCandidateOutput } from "../src/due-diligence-candidate";

const script = new URL("../../../skills/work-due-diligence-candidate/due-diligence/scripts/review.cjs", import.meta.url);
const pack = new URL("../../../skills/starter-packs/work-due-diligence/0.1.0.json", import.meta.url);
type Input = z.input<typeof DueDiligenceCandidateInput>;
const { reviewDiligencePacket } = createRequire(import.meta.url)(script.pathname) as {
  reviewDiligencePacket: (input: Input) => unknown;
};

const source = { sourceId: "fixture-record", versionId: "v1", sha256: "a".repeat(64) };
const base = { projectId: "fixture-project", packetId: "fixture-packet" };
const observation: Input["observations"][number] = {
  ...base, observationId: "read-a", itemId: "register", source, anchor: "a", status: "reviewable",
};
function fixture(): Input {
  return {
    ...base, syntheticOnly: true, registerSource: { ...source, sourceId: "fixture-register" },
    items: [
      { itemId: "register", area: "corporate-records", expectedSource: source, requiredAnchors: ["a", "b"] },
      { itemId: "handoff", area: "operations-records", expectedSource: source, requiredAnchors: ["a"] },
    ],
    observations: [observation],
  };
}

function run(input: Input) {
  return DueDiligenceCandidateOutput.parse(reviewDiligencePacket(DueDiligenceCandidateInput.parse(input)));
}

it("packs the exact reviewed implementation", () => {
  const skill = JSON.parse(readFileSync(pack, "utf8")).skills[0];
  expect(skill.semanticVersion).toBe("0.1.0");
  const entry = skill.files.find((file: { path: string }) => file.path.endsWith("scripts/review.cjs"));
  expect(entry.contentBase64).toBe(readFileSync(script).toString("base64"));
});

it("counts full anchor coverage by area only when all registered anchors are readable", () => {
  const input = fixture();
  expect(run(input).areas.map(area => area.reviewableItems)).toEqual([0, 0]);
  input.observations.push({ ...observation, observationId: "read-b", anchor: "b" });
  const result = run(input);
  expect(result.areas.map(area => [area.registeredItems, area.reviewableItems])).toEqual([[1, 1], [1, 0]]);
  expect(result.humanReviewRequired).toBe(true);
});

it("preserves unreadability and conflicts while excluding old and unregistered anchors", () => {
  const input = fixture();
  input.observations.push({ ...observation, observationId: "a-counter", status: "unreadable" },
    { ...observation, observationId: "blocked-b", anchor: "b", status: "unreadable" },
    { ...observation, observationId: "old-b", anchor: "b", source: { ...source, versionId: "v2" } },
    { ...observation, observationId: "extra", anchor: "c" });
  expect(run(input).areas[0]?.items[0]).toMatchObject({
    status: "coverage-incomplete", anchors: [{ status: "conflicting" }, { status: "unreadable" }],
    obsoleteObservationIds: ["old-b"], unregisteredObservationIds: ["extra"],
  });
});

it("refuses cross-packet and duplicate fixture observations", () => {
  const input = fixture();
  expect(() => run({ ...input, observations: [{ ...observation, packetId: "other" }] })).toThrow("S121_SCOPE_OR_ITEM_MISMATCH");
  expect(() => run({ ...input, observations: [{ ...observation, projectId: "other" }] })).toThrow("S121_SCOPE_OR_ITEM_MISMATCH");
  expect(() => run({ ...input, observations: [observation, observation] })).toThrow("S121_INVALID_REGISTER");
});
