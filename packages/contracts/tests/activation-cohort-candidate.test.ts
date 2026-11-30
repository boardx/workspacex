import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { ActivationCohortCandidateInput, ActivationCohortCandidateOutput } from "../src/activation-cohort-candidate";

const { coverage } = createRequire(import.meta.url)("../../../skills/work-activation-cohort-candidate/user-activation/scripts/cohort.cjs") as {
  coverage: (input: unknown) => unknown;
};
const reached = { subjectId: "user-a", unit: "user", signUpDate: "2026-11-01", events: [
  { eventId: "1", kind: "core-action", at: "2026-11-01" },
  { eventId: "2", kind: "core-action", at: "2026-11-03" },
] };
const ended = { ...reached, subjectId: "user-b", events: [
  { eventId: "1", kind: "core-action", at: "2026-11-01" },
  { eventId: "2", kind: "core-action", at: "2026-11-04" },
] };
const censored = { subjectId: "user-c", unit: "user", signUpDate: "2026-11-03", events: [] };
const fixture = {
  syntheticOnly: true, unit: "user", dataCutoff: "2026-11-11",
  eventTaxonomy: ["core-action", "retained"], consentCoverage: "unknown",
  retention: { event: "retained", horizonDays: 7, activeRule: "any" },
  candidate: { event: "core-action", threshold: 2, windowDays: 3 },
  subjects: [reached, ended, censored],
};
const run = (changes = {}) => ActivationCohortCandidateOutput.parse(coverage(ActivationCohortCandidateInput.parse({ ...fixture, ...changes })));

it("excludes young subjects from the denominator, applies half-open windows, and reports aggregates only", () => {
  expect(run()).toEqual({ mode: "synthetic-activation-coverage", unit: "user",
    population: { observed: 3, eligible: 2, censored: 1, activated: 1 },
    activationCoverage: 0.5, topOfFunnelBiased: true, retentionEvaluated: false,
  });
});

it("does not report zero coverage when no subject is mature enough", () => {
  expect(run({ subjects: [censored], consentCoverage: "complete" })).toMatchObject({
    population: { eligible: 0, censored: 1, activated: 0 }, activationCoverage: null, topOfFunnelBiased: false,
  });
});

it("protects unit and taxonomy boundaries", () => {
  expect(() => run({ subjects: [{ ...reached, unit: "account" }] })).toThrow("UNIT_MISMATCH");
  expect(() => run({ candidate: { ...fixture.candidate, event: "unknown" } })).toThrow("EVENT_NOT_IN_TAXONOMY");
  expect(() => run({ retention: undefined })).toThrow();
});

it("rejects duplicate subjects and events outside the frozen data cutoff", () => {
  expect(() => run({ subjects: [reached, reached] })).toThrow("INPUT_INVALID");
  expect(() => run({ subjects: [{ ...reached, events: [{ eventId: "future", kind: "retained", at: "2026-11-12" }] }] }))
    .toThrow("INPUT_INVALID");
});
