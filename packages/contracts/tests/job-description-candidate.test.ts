import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { z } from "zod";
import { JobDescriptionCandidateInput, JobDescriptionCandidateOutput } from "../src/job-description-candidate";

const script = new URL("../../../skills/work-job-description-candidate/job-description/scripts/review.cjs", import.meta.url);
const pack = new URL("../../../skills/starter-packs/work-job-description/0.1.0.json", import.meta.url);
type Input = z.input<typeof JobDescriptionCandidateInput>;
const { assembleDescription } = createRequire(import.meta.url)(script.pathname) as { assembleDescription: (input: Input) => unknown };
const source = { documentId: "fixture-role", versionId: "v1", sha256: "a".repeat(64), anchor: "purpose" };
const roleDraftId = "fixture-draft";
const purpose = { section: "purpose", source } as const;
const responsibilities = { section: "responsibilities", source: { ...source, anchor: "responsibilities" } } as const;
function fixture(): Input {
  return { syntheticOnly: true, roleDraftId, sections: [responsibilities, purpose],
    excerpts: [{ ...purpose, roleDraftId, text: "Maintain the fictional archive." },
      { ...responsibilities, roleDraftId, text: "Organize fixture records." }] };
}
function run(input: Input) {
  return JobDescriptionCandidateOutput.parse(assembleDescription(JobDescriptionCandidateInput.parse(input)));
}

it("matches the exact packed script and assembles a traceable internal draft in stable order", () => {
  const skill = JSON.parse(readFileSync(pack, "utf8")).skills[0];
  expect(skill.semanticVersion).toBe("0.1.0");
  expect(skill.files.find((file: { path: string }) => file.path.endsWith("scripts/review.cjs")).contentBase64)
    .toBe(readFileSync(script).toString("base64"));
  expect(run(fixture())).toMatchObject({
    status: "ready-for-internal-review", humanReviewRequired: true,
    sections: [{ ...purpose, text: "Maintain the fictional archive." }, { ...responsibilities, text: "Organize fixture records." }],
  });
});

it("distinguishes stale and blank inputs from conflicting exact text", () => {
  const input = fixture();
  input.excerpts = [{ ...purpose, roleDraftId, text: "   " },
    { ...responsibilities, source: { ...responsibilities.source, versionId: "stale" }, roleDraftId, text: "Old." }];
  expect(run(input)).toMatchObject({ status: "incomplete-draft", sections: [
    { status: "missing", text: null }, { status: "source-mismatch", text: null },
  ] });
  const other = fixture();
  other.excerpts.push({ ...purpose, roleDraftId, text: "Different draft claim." });
  expect(run(other).sections[0]).toMatchObject({ status: "conflicting-text", text: null });
});

it("rejects foreign material, incomplete plans and individual data", () => {
  const input = fixture();
  expect(() => run({ ...input, excerpts: [{ ...purpose, roleDraftId: "foreign", text: "Invalid." }] })).toThrow("S128_DRAFT_SCOPE_MISMATCH");
  expect(() => run({ ...input, sections: [purpose, purpose] })).toThrow("S128_INVALID_SECTION_PLAN");
  expect(JobDescriptionCandidateInput.safeParse({ ...input, candidateId: "individual" }).success).toBe(false);
});
