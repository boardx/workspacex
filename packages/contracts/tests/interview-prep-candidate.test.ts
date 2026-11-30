import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { z } from "zod";
import { InterviewPrepCandidateInput, InterviewPrepCandidateOutput } from "../src/interview-prep-candidate";

const script = new URL("../../../skills/work-interview-prep-candidate/interview-prep/scripts/review.cjs", import.meta.url);
const pack = new URL("../../../skills/starter-packs/work-interview-prep/0.1.0.json", import.meta.url);
type Input = z.input<typeof InterviewPrepCandidateInput>;
const { reviewInterviewFormat } = createRequire(import.meta.url)(script.pathname) as {
  reviewInterviewFormat: (input: Input) => unknown;
};
const reference = { documentId: "fixture-guide", versionId: "v1", sha256: "a".repeat(64), anchor: "shared" };
const formatId = "fixture-format";
const questions = { phase: "candidate-questions", plannedMinutes: 12, minimumMinutes: 10, reference } as const;
const outline = { phase: "format-outline", plannedMinutes: 18, minimumMinutes: 15, reference } as const;
function fixture(): Input {
  return { syntheticOnly: true, formatId, referenceBudgetMinutes: 30, segments: [questions, outline],
    materials: [questions, outline].map(({ phase }) => ({ phase, formatId, source: reference })) };
}
function run(input: Input) {
  return InterviewPrepCandidateOutput.parse(reviewInterviewFormat(InterviewPrepCandidateInput.parse(input)));
}

it("packs the exact reviewed script and returns an ordered generic format at the budget boundary", () => {
  const skill = JSON.parse(readFileSync(pack, "utf8")).skills[0];
  expect(skill.semanticVersion).toBe("0.1.0");
  const entry = skill.files.find((file: { path: string }) => file.path.endsWith("scripts/review.cjs"));
  expect(entry.contentBase64).toBe(readFileSync(script).toString("base64"));
  const result = run(fixture());
  expect(result).toMatchObject({ totalPlannedMinutes: 30, availableMinutes: 0, status: "ready-for-format-review", humanReviewRequired: true });
  expect(result.segments.map(segment => segment.phase)).toEqual(["format-outline", "candidate-questions"]);
});

it("holds over-budget formats and preserves a below-minimum question segment as a separate gap", () => {
  const input = fixture();
  expect(run({ ...input, referenceBudgetMinutes: 29 })).toMatchObject({ availableMinutes: -1, status: "format-review-held" });
  expect(run({ ...input, segments: [{ ...questions, plannedMinutes: 9 }, outline] }).segments[1]?.timeStatus).toBe("below-minimum");
});

it("distinguishes wrong-version from missing reference material", () => {
  const input = fixture();
  input.materials = [{ formatId, phase: questions.phase, source: { ...reference, versionId: "stale" } }];
  expect(run(input).segments.map(segment => segment.materialStatus)).toEqual(["reference-missing", "reference-mismatch"]);
});

it("rejects absent mandatory phases, foreign format references and individual data", () => {
  const input = fixture();
  expect(() => run({ ...input, segments: [outline] })).toThrow("S130_INVALID_FORMAT");
  expect(() => run({ ...input, materials: [{ formatId: "unrelated", phase: outline.phase, source: reference }] })).toThrow("S130_MATERIAL_SCOPE_MISMATCH");
  expect(InterviewPrepCandidateInput.safeParse({ ...input, candidateId: "person" }).success).toBe(false);
});
