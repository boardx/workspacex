import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { z } from "zod";
import { ProspectScreenCandidateInput, ProspectScreenCandidateOutput } from "../src/prospect-screen-candidate";

const script = new URL("../../../skills/work-prospect-screen-candidate/prospecting/scripts/review.cjs", import.meta.url);
const pack = new URL("../../../skills/starter-packs/work-prospect-screen/0.1.0.json", import.meta.url);
type Input = z.input<typeof ProspectScreenCandidateInput>;
const { reviewProspects } = createRequire(import.meta.url)(script.pathname) as { reviewProspects: (input: Input) => unknown };
const row = { rowRef: "fixture-1", domain: "demo.example", sector: "manufacturing", region: "east", suppression: "clear" } as const;
function run(rows: Input["rows"]) {
  const input = { syntheticOnly: true, criteria: { sector: "manufacturing", region: "east" }, rows };
  return ProspectScreenCandidateOutput.parse(reviewProspects(ProspectScreenCandidateInput.parse(input)));
}
it("packs the exact new version, consolidates verified company matches and keeps source identifiers", () => {
  const skill = JSON.parse(readFileSync(pack, "utf8")).skills[0];
  expect(skill.semanticVersion).toBe("1.0.1");
  expect(skill.files.find((file: { path: string }) => file.path.endsWith("scripts/review.cjs")).contentBase64)
    .toBe(readFileSync(script).toString("base64"));
  expect(run([row, { ...row, rowRef: "fixture-2" }]).companies).toMatchObject([
    { status: "review-candidate", sourceRowRefs: ["fixture-1", "fixture-2"] },
  ]);
});
it("preserves explicit suppression even if another row is clear and checks unavailable suppression separately", () => {
  expect(run([row, { ...row, rowRef: "fixture-2", suppression: "existing-customer" }]).companies[0])
    .toMatchObject({ status: "suppressed", suppression: ["clear", "existing-customer"] });
  expect(run([row, { ...row, rowRef: "fixture-2", suppression: "unchecked" }]).companies[0]?.status).toBe("coverage-gap");
});
it("distinguishes mismatch, conflict and missing and rejects nonfixture domains and duplicate IDs", () => {
  expect(run([{ ...row, region: "west" }]).companies[0]?.status).toBe("criteria-mismatch");
  expect(run([row, { ...row, rowRef: "fixture-2", region: "west" }]).companies[0]?.status).toBe("conflicting-evidence");
  expect(run([{ ...row, region: null }]).companies[0]?.status).toBe("coverage-gap");
  expect(() => run([{ ...row, domain: "not-fixture.org" }])).toThrow();
  expect(() => run([row, row])).toThrow("S024_DUPLICATE_SOURCE_ROW");
});
