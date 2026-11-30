import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { z } from "zod";
import { PolicyQaCandidateInput, PolicyQaCandidateOutput } from "../src/policy-qa-candidate";

const script = new URL("../../../skills/work-policy-qa-candidate/policy-qa/scripts/review.cjs", import.meta.url);
const pack = new URL("../../../skills/starter-packs/work-policy-qa/0.1.0.json", import.meta.url);
type Input = z.input<typeof PolicyQaCandidateInput>;
const { answerDocumentationQuestion } = createRequire(import.meta.url)(script.pathname) as {
  answerDocumentationQuestion: (input: Input) => unknown;
};

const source = { documentId: "fixture-handbook", versionId: "v1", sha256: "a".repeat(64), anchor: "home" };
const workspaceId = "fixture-workspace";
const question = { key: "documentation-home", locale: "en-US" } as const;
const index = { ...question, source };
const row = { ...index, workspaceId, text: "Open the fixture documentation home." };

function fixture(): Input {
  return { syntheticOnly: true, workspaceId, question, documentIndex: [index], excerpts: [row] };
}
function run(input: Input) {
  return PolicyQaCandidateOutput.parse(answerDocumentationQuestion(PolicyQaCandidateInput.parse(input)));
}

it("packs the versioned method and returns the cited excerpt verbatim", () => {
  const skill = JSON.parse(readFileSync(pack, "utf8")).skills[0];
  expect(skill.semanticVersion).toBe("0.1.0");
  const entry = skill.files.find((file: { path: string }) => file.path.endsWith("scripts/review.cjs"));
  expect(entry.contentBase64).toBe(readFileSync(script).toString("base64"));
  expect(run(fixture())).toMatchObject({ status: "documentation-excerpt", answer: row.text, citation: source, humanReviewRequired: true });
});

it("distinguishes absent topic, absent locale and stale edition without fallback", () => {
  const input = fixture();
  expect(run({ ...input, question: { ...question, key: "help-channel" } }).status).toBe("question-not-indexed");
  expect(run({ ...input, question: { ...question, locale: "zh-CN" } }).status).toBe("locale-not-indexed");
  expect(run({ ...input, excerpts: [{ ...row, source: { ...source, versionId: "old" } }] }))
    .toMatchObject({ status: "exact-edition-unavailable", answer: null, citation: null });
});

it("withholds contradictory excerpts even when coordinates are identical", () => {
  const input = fixture();
  expect(run({ ...input, excerpts: [row, { ...row, text: "Contradictory fixture text." }] }))
    .toMatchObject({ status: "conflicting-excerpts", answer: null, citation: null });
  expect(run({ ...input, excerpts: [row, { ...row }] }).answer).toBe(row.text);
});

it("refuses cross-workspace data, ambiguous index and individual eligibility questions", () => {
  const input = fixture();
  expect(() => run({ ...input, excerpts: [{ ...row, workspaceId: "elsewhere" }] })).toThrow("S127_SCOPE_MISMATCH");
  expect(() => run({ ...input, documentIndex: [index, index] })).toThrow("S127_AMBIGUOUS_DOCUMENT_INDEX");
  expect(PolicyQaCandidateInput.safeParse({ ...input, question: { ...question, key: "candidate-eligibility" } }).success).toBe(false);
});
