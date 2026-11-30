import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { z } from "zod";
import { DataProfileCandidateInput, DataProfileCandidateOutput } from "../src/data-profile-candidate";

const script = new URL("../../../skills/work-data-profile-candidate/data-exploration/scripts/review.cjs", import.meta.url);
const pack = new URL("../../../skills/starter-packs/work-data-profile/0.1.0.json", import.meta.url);
type Input = z.input<typeof DataProfileCandidateInput>;
const { profileSyntheticData } = createRequire(import.meta.url)(script.pathname) as { profileSyntheticData: (input: Input) => unknown };

function fixture(): Input {
  return {
    syntheticOnly: true, mode: "profile", source: { datasetId: "fixture", versionId: "v1", sha256: "a".repeat(64) },
    rowCount: 10, basis: "full", grainKeys: Array.from({ length: 10 }, (_, index) => index),
    metrics: [{ name: "amount", values: Array.from({ length: 10 }, (_, index) => index - 1) }],
  };
}
function run(input: Input) {
  return DataProfileCandidateOutput.parse(profileSyntheticData(DataProfileCandidateInput.parse(input)));
}
it("packages the exact method and calculates nearest-rank aggregates", () => {
  const skill = JSON.parse(readFileSync(pack, "utf8")).skills[0];
  expect(skill.semanticVersion).toBe("1.0.1");
  expect(skill.files.find((file: { path: string }) => file.path.endsWith("scripts/review.cjs")).contentBase64)
    .toBe(readFileSync(script).toString("base64"));
  expect(run(fixture())).toMatchObject({
    grain: { status: "verified", duplicateRowCount: 0 }, humanReviewRequired: true,
    columns: [{ basis: "full", status: "profiled", numeric: { p1: -1, p50: 3, p99: 8, missingCount: 0, zeroCount: null, negativeCount: null } }],
  });
});
it("keeps a sample unverified but refutes grain if repeat keys are actually observed", () => {
  const input = { ...fixture(), basis: "sample" as const };
  expect(run(input).grain).toMatchObject({ status: "unverified", reason: "sample-only" });
  expect(run(input).columns[0]?.basis).toBe("sample");
  input.grainKeys[1] = 0;
  expect(run(input).grain).toMatchObject({ status: "refuted", reason: "duplicate-observed", duplicateRowCount: null });
});
it("withholds small metric cells, treats unknown keys as unverified and rejects misalignment", () => {
  const input = fixture();
  input.grainKeys[1] = null;
  input.metrics = [{ name: "amount", values: [1, 2, 3, 4, 5, 6, 7, 8, 9, null] }];
  expect(run(input)).toMatchObject({ grain: { status: "unverified", reason: "missing-key" },
    columns: [{ status: "suppressed-small-cell", numeric: null }] });
  expect(() => run({ ...input, rowCount: 9 })).toThrow("S157_MISALIGNED_PROFILE");
});
