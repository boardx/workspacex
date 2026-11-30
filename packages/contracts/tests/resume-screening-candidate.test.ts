import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { z } from "zod";
import { ResumeScreeningCandidateInput, ResumeScreeningCandidateOutput } from "../src/resume-screening-candidate";

const script = new URL("../../../skills/work-resume-screening-candidate/resume-screening/scripts/review.cjs", import.meta.url);
const pack = new URL("../../../skills/starter-packs/work-resume-screening/0.1.0.json", import.meta.url);
type Input = z.input<typeof ResumeScreeningCandidateInput>;
const { checkScreeningWorkflowPacket } = createRequire(import.meta.url)(script.pathname) as {
  checkScreeningWorkflowPacket: (input: Input) => unknown;
};
const packetId = "fixture-process-packet";
const source = { documentId: "fixture-instructions", versionId: "v1", sha256: "a".repeat(64) };
const instructions = { material: "review-instructions", source, required: true } as const;
const observation = { packetId, material: instructions.material, source, inspection: "readable" } as const;

function fixture(): Input {
  return { syntheticOnly: true, packetId,
    expected: [instructions, { material: "handoff-procedure", source, required: false }],
    inspections: [observation] };
}
function run(input: Input) {
  return ResumeScreeningCandidateOutput.parse(checkScreeningWorkflowPacket(ResumeScreeningCandidateInput.parse(input)));
}

it("packs the exact implementation and preserves optional gaps without blocking process review", () => {
  const skill = JSON.parse(readFileSync(pack, "utf8")).skills[0];
  expect(skill.semanticVersion).toBe("0.1.0");
  expect(skill.files.find((file: { path: string }) => file.path.endsWith("scripts/review.cjs")).contentBase64)
    .toBe(readFileSync(script).toString("base64"));
  const result = run(fixture());
  expect(result).toMatchObject({ status: "ready-for-process-review", humanReviewRequired: true });
  expect(result.materials.map(material => material.status)).toEqual(["readable", "unavailable"]);
});

it("holds on stale, unreadable, and conflicting required materials", () => {
  const input = fixture();
  expect(run({ ...input, inspections: [{ ...observation, source: { ...source, versionId: "old" } }] }))
    .toMatchObject({ status: "process-review-held", materials: [{ status: "source-mismatch" }, { status: "unavailable" }] });
  expect(run({ ...input, inspections: [{ ...observation, inspection: "unreadable" }] }).materials[0]?.status).toBe("unreadable");
  expect(run({ ...input, inspections: [observation, { ...observation, inspection: "unreadable" }] }).materials[0]?.status).toBe("conflicting");
});

it("rejects other packet metadata, duplicate definitions and personal data", () => {
  const input = fixture();
  expect(() => run({ ...input, inspections: [{ ...observation, packetId: "another" }] })).toThrow("S129_PACKET_SCOPE_MISMATCH");
  expect(() => run({ ...input, expected: [instructions, instructions] })).toThrow("S129_INVALID_PROCESS_PACKET");
  expect(ResumeScreeningCandidateInput.safeParse({ ...input, inspections: [{ ...observation, candidateId: "person" }] }).success).toBe(false);
});
