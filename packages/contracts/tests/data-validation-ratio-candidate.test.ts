import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { DataValidationRatioCandidateInput, DataValidationRatioCandidateOutput } from "../src/data-validation-ratio-candidate";

const require = createRequire(import.meta.url);
const script = "../../../skills/work-data-validation-ratio-candidate/data-validation/scripts/recompute.cjs";
const { recomputeRatio } = require(script) as { recomputeRatio: (input: unknown) => unknown };
const metricContract = {
  projectId: "p", metricId: "selection-ratio", versionId: "v7", contractSha256: "4".repeat(64),
  denominator: "eligible-observations", numerator: "converted-eligible-observations", unit: "parts-per-million",
};
const evaluationWindow = { startInclusive: "2026-10-01T00:00:00.000Z", endExclusive: "2026-11-01T00:00:00.000Z" };
type Row = { observationId: string; observedAt: string; eligible: boolean | null; converted: boolean | null };
const observations: Row[] = [
  { observationId: "before", observedAt: "2026-09-30T23:59:59.999Z", eligible: true, converted: true },
  { observationId: "start", observedAt: evaluationWindow.startInclusive, eligible: true, converted: true },
  { observationId: "inside", observedAt: "2026-10-21T12:00:00.000Z", eligible: true, converted: false },
  { observationId: "inside-2", observedAt: "2026-10-25T12:00:00.000Z", eligible: true, converted: false },
  { observationId: "ineligible", observedAt: "2026-10-27T12:00:00.000Z", eligible: false, converted: null },
  { observationId: "end", observedAt: evaluationWindow.endExclusive, eligible: true, converted: true },
];
const ref = (rows: Row[]) => ({
  projectId: "p", sourceId: "events", versionId: "v3", sha256: createHash("sha256")
    .update(JSON.stringify(rows.map(row => [row.observationId, row.observedAt, row.eligible, row.converted]))).digest("hex"),
});
const figures = { numerator: 1, denominator: 3, ratioPpm: 333333 };
const claim = { metricContract, window: evaluationWindow, figures };
const input = { syntheticOnly: true, projectId: "p", datasetRef: ref(observations), metricContract, evaluationWindow, claim, observations };
const run = (changes = {}) => DataValidationRatioCandidateOutput.parse(
  recomputeRatio(DataValidationRatioCandidateInput.parse({ ...input, ...changes })),
);
const withRows = (rows: Row[]) => ({ observations: rows, datasetRef: ref(rows) });

it("ships the tested executable as an exact new package", () => {
  const pack = JSON.parse(readFileSync(new URL("../../../skills/starter-packs/work-data-validation-ratio/0.1.0.json", import.meta.url), "utf8"));
  const method = pack.skills[0].files.find(({ path }: { path: string }) => path === "scripts/recompute.cjs");
  expect(pack.skills[0].semanticVersion).toBe("4.0.0");
  expect(Buffer.from(method.contentBase64, "base64")).toEqual(readFileSync(require.resolve(script)));
});

it("independently computes a half-open window ratio with declared source and exact definition", () => {
  expect(run()).toMatchObject({
    status: "recomputed-match", recomputed: figures, deltaPpm: 0, includedObservations: 4, excludedOutsideWindow: 2,
    sourceAuthorityVerified: false, humanReviewRequired: true, findings: [], datasetRef: ref(observations),
  });
});

it("detects scaled and denominator-shift claims against the same observations", () => {
  const changed = { numerator: 2, denominator: 4, ratioPpm: 500000 };
  expect(run({ claim: { ...claim, figures: changed } })).toMatchObject({
    status: "blocked", recomputed: figures, claimed: changed, deltaPpm: -166667,
    findings: ["claimed-count-mismatch", "recompute-mismatch"],
  });
  expect(run({ claim: { ...claim, figures: { numerator: 2, denominator: 6, ratioPpm: 333333 } } })).toMatchObject({
    status: "blocked", deltaPpm: 0, findings: ["claimed-count-mismatch"],
  });
});

it.each([
  [[], "no-observations-in-window"],
  [[{ ...observations[1]!, eligible: null }], "unknown-observation"],
  [[{ ...observations[1]!, converted: null }], "unknown-observation"],
  [[{ ...observations[1]!, eligible: false }], "ineligible-conversion"],
])("keeps indeterminate input unresolved (%j)", (rows, finding) => {
  expect(run(withRows(rows))).toMatchObject({
    status: "blocked", recomputed: null, deltaPpm: null, findings: [finding],
  });
});

it("distinguishes a zero denominator from a known zero conversion ratio", () => {
  expect(run({ ...withRows([observations[4]!]), claim: { ...claim, figures: { numerator: 0, denominator: 0, ratioPpm: null } } })).toMatchObject({
    status: "blocked", recomputed: { numerator: 0, denominator: 0, ratioPpm: null }, deltaPpm: null, findings: ["zero-denominator"],
  });
  expect(run({ ...withRows([observations[2]!]), claim: { ...claim, figures: { numerator: 0, denominator: 1, ratioPpm: 0 } } })).toMatchObject({
    status: "recomputed-match", recomputed: { numerator: 0, denominator: 1, ratioPpm: 0 },
  });
});

it.each([
  [{ datasetRef: { ...ref(observations), projectId: "other" } }, "S158_SOURCE_SCOPE_MISMATCH"],
  [{ datasetRef: { ...ref(observations), sha256: "0".repeat(64) } }, "S158_SNAPSHOT_DRIFT"],
  [{ claim: { ...claim, metricContract: { ...metricContract, versionId: "stale" } } }, "S158_CLAIM_CONTRACT_MISMATCH"],
  [{ claim: { ...claim, window: { ...evaluationWindow, endExclusive: "2026-11-02T00:00:00.000Z" } } }, "S158_CLAIM_CONTRACT_MISMATCH"],
  [withRows([observations[1]!, observations[1]!]), "S158_DUPLICATE_OBSERVATION"],
])("rejects drift or conflicting fixture identity (%j)", (changes, code) => {
  expect(() => run(changes)).toThrow(code);
});

it("rejects pre-aggregated observations and asserted source authority", () => {
  expect(() => run({ observations: [{ ...observations[1], subtotal: 20 }] })).toThrow();
  expect(() => run({ sourceAuthorityVerified: true })).toThrow();
});
