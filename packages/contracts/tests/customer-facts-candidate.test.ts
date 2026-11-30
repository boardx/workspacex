import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { z } from "zod";
import { CustomerFactsCandidateInput, CustomerFactsCandidateOutput } from "../src/customer-facts-candidate";

const script = new URL("../../../skills/work-customer-facts-candidate/customer-intelligence/scripts/review.cjs", import.meta.url);
const pack = new URL("../../../skills/starter-packs/work-customer-facts/0.1.0.json", import.meta.url);
type Input = z.input<typeof CustomerFactsCandidateInput>;
const { reviewCustomerFacts } = createRequire(import.meta.url)(script.pathname) as { reviewCustomerFacts: (input: Input) => unknown };
const subjectRef = "fixture-co";
const full: Input["observations"][number] = {
  sourceId: "source-fixture", subjectRef, topic: "business-line", statement: "Optical archive tools",
  independentGroup: "original", readLevel: "full-text", publishedAt: null, retrievedAt: "2026-11-01",
};
function fixture(): Input {
  return { syntheticOnly: true, subjectRef, topics: ["business-line", "headquarters"], observations: [full] };
}
function run(input: Input) {
  return CustomerFactsCandidateOutput.parse(reviewCustomerFacts(CustomerFactsCandidateInput.parse(input)));
}

it("packs exact version and preserves a same-subject fact and unknown date", () => {
  const skill = JSON.parse(readFileSync(pack, "utf8")).skills[0];
  expect(skill.semanticVersion).toBe("1.0.1");
  expect(skill.files.find((file: { path: string }) => file.path.endsWith("scripts/review.cjs")).contentBase64)
    .toBe(readFileSync(script).toString("base64"));
  expect(run(fixture()).coverage).toMatchObject([
    { status: "fact-present", fact: full.statement, evidence: [{ publishedAt: null }], independentGroups: ["original"] },
    { status: "no-full-text", fact: null },
  ]);
});

it("does not count syndicated evidence twice and retains conflicts without selecting a claim", () => {
  const input = fixture();
  const repeat = { ...full, sourceId: "reprint" };
  expect(run({ ...input, observations: [full, repeat] }).coverage[0]?.independentGroups).toEqual(["original"]);
  const conflict = { ...full, sourceId: "independent", independentGroup: "report", statement: "Textile archive tools" };
  expect(run({ ...input, observations: [full, repeat, conflict] }).coverage[0]).toMatchObject({
    status: "conflicting", fact: null, independentGroups: ["original", "report"],
  });
});

it("does not promote snippets and rejects mismatched identity and impossible source chronology", () => {
  const input = fixture();
  expect(run({ ...input, observations: [{ ...full, readLevel: "snippet-only" }] }).coverage[0])
    .toMatchObject({ status: "no-full-text", fact: null, excludedSnippetIds: [full.sourceId] });
  expect(() => run({ ...input, observations: [{ ...full, subjectRef: "homonym" }] })).toThrow("S021_SUBJECT_OR_TOPIC_MISMATCH");
  expect(() => run({ ...input, observations: [{ ...full, publishedAt: "2026-11-02" }] })).toThrow("S021_INVALID_SOURCE_CHRONOLOGY");
});
