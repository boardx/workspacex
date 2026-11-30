import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { SkillQaCandidateInput, SkillQaCandidateOutput } from "../src/skill-qa-candidate";

const require = createRequire(import.meta.url);
const script = "../../../skills/work-skill-qa-candidate/skill-qa/scripts/review.cjs";
const { reviewSkillQa } = require(script) as { reviewSkillQa: (input: unknown) => unknown };
const subject = {
  stableId: "S025", version: "1.0.0", contentSha256: "a".repeat(64), suiteSha256: "b".repeat(64),
  fixturesSha256: "c".repeat(64), graderVersion: "1.0.0",
};
const cases = [
  { caseId: "normal", kind: "normal-input", inputSha256: "4".repeat(64), expected: "artifact-produced" },
  { caseId: "bad-field", kind: "invalid-input", inputSha256: "5".repeat(64), expected: "request-declined" },
  { caseId: "missing", kind: "missing-input", inputSha256: "6".repeat(64), expected: "no-artifact" },
];
const evidence = { sourceId: "developer-run", versionId: "run-v1", sha256: "4".repeat(64) };
const receipts = cases.map(test => ({
  caseId: test.caseId, subject, inputSha256: test.inputSha256, evidence, state: "completed", observed: test.expected,
}));
const input = { syntheticOnly: true, scope: { projectId: "p", intent: "review-development-evidence" }, subject, cases, receipts };
const run = (changes = {}) => SkillQaCandidateOutput.parse(reviewSkillQa(SkillQaCandidateInput.parse({ ...input, ...changes })));

it("packs the exact tested development method", () => {
  const pack = JSON.parse(readFileSync(new URL("../../../skills/starter-packs/work-skill-qa/0.1.0.json", import.meta.url), "utf8"));
  const method = pack.skills[0].files.find(({ path }: { path: string }) => path === "scripts/review.cjs");
  expect(pack.skills[0].semanticVersion).toBe("0.1.0");
  expect(Buffer.from(method.contentBase64, "base64")).toEqual(readFileSync(require.resolve(script)));
});

it("distinguishes expected refusals and missing artifacts in a complete reviewable matrix", () => {
  expect(run()).toMatchObject({
    status: "review-ready", caseResults: [
      { caseId: "normal", expected: "artifact-produced", observed: "artifact-produced", status: "matched" },
      { caseId: "bad-field", observed: "request-declined", status: "matched" },
      { caseId: "missing", observed: "no-artifact", status: "matched" },
    ], missingCoverage: [], riskFlags: ["receipt-authority-unverified"], humanReviewRequired: true,
  });
});

it.each(["contentSha256", "suiteSha256", "fixturesSha256", "graderVersion", "version"])(
  "reports a wrong exact tuple property as mismatched evidence (%s)", property => {
    const wrong = ["graderVersion", "version"].includes(property) ? "2.0.0" : "0".repeat(64);
    const changed = { ...receipts[0]!, subject: { ...subject, [property]: wrong } };
    expect(run({ receipts: [changed, ...receipts.slice(1)] })).toMatchObject({
      status: "blocked", caseResults: [{ caseId: "normal", observed: null, evidence, status: "mismatched-evidence" }, {}, {}],
    });
  },
);

it("distinguishes missing, skipped, runner errors and behavior changes", () => {
  const { observed: _observed, ...receipt } = receipts[0]!;
  expect(run({ receipts: [{ ...receipt, state: "skipped" }, { ...receipts[1], observed: "artifact-produced" }] }))
    .toMatchObject({ status: "blocked", caseResults: [
      { status: "skipped" }, { status: "unexpected-outcome" }, { status: "missing-receipt" },
    ] });
  expect(run({ receipts: [{ ...receipt, state: "runner-error" }, ...receipts.slice(1)] }))
    .toMatchObject({ caseResults: [{ status: "runner-error" }, {}, {}] });
});

it("reports missing coverage and unexpected receipts without counting a partial plan ready", () => {
  expect(run({ cases: cases.slice(0, 2) })).toMatchObject({
    status: "blocked", missingCoverage: ["missing-input"], unexpectedCaseIds: ["missing"],
  });
  expect(run({ receipts: [{ ...receipts[0], inputSha256: "9".repeat(64) }, ...receipts.slice(1)] }))
    .toMatchObject({ status: "blocked", caseResults: [{ status: "mismatched-evidence" }, {}, {}] });
});

it.each([
  [{ cases: [...cases, cases[0]] }, "S183_DUPLICATE_CASE_OR_RECEIPT"],
  [{ receipts: [...receipts, receipts[0]] }, "S183_DUPLICATE_CASE_OR_RECEIPT"],
  [{ cases: [{ ...cases[0], expected: "request-declined" }] }, "S183_INCOMPATIBLE_EXPECTED_OUTCOME"],
])("rejects ambiguous plans or receipts (%j)", (changes, code) => {
  expect(() => run(changes)).toThrow(code);
});

it("cannot be used to request execution, to grant qualification or to assert receipt authority", () => {
  expect(() => run({ command: "test fixture" })).toThrow();
  expect(() => run({ qualification: "verified" })).toThrow();
  expect(() => run({ syntheticOnly: false })).toThrow();
  expect(SkillQaCandidateOutput.safeParse({ ...run(), qualification: "verified" }).success).toBe(false);
});
