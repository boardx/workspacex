import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { DataContextCandidateInput, DataContextCandidateOutput } from "../src/data-context-candidate";

const require = createRequire(import.meta.url);
const script = "../../../skills/work-data-context-candidate/data-context-extraction/scripts/extract.cjs";
const { extractDataContext } = require(script) as { extractDataContext: (input: unknown) => unknown };
const scope = { projectId: "p1", datasetId: "visits" };
const countField = { key: "visit_count", kind: "integer", unit: "visits", nullable: false };
const otherField = { key: "actor", kind: "identifier", unit: null, nullable: true };
const primary = {
  scope,
  evidence: { sourceId: "a-schema", versionId: "v3", anchor: "columns-1-to-4", sha256: "b".repeat(64) },
  rowGrain: "daily-total",
  timeBasis: "period-end-utc",
  fields: [countField, otherField],
};
const secondary = {
  ...primary,
  evidence: { sourceId: "b-dictionary", versionId: "v2", anchor: "tab-daily", sha256: "a".repeat(64) },
  fields: [{ ...countField }],
};
const input = {
  syntheticOnly: true, intent: "Determine the recorded grain and timing for a new metric.",
  scope, requestedFields: ["visit_count"], sources: [secondary, primary],
};
const run = (changes = {}) => DataContextCandidateOutput.parse(extractDataContext(DataContextCandidateInput.parse({ ...input, ...changes })));

it("ships the exact tested executable in the immutable package", () => {
  const pack = JSON.parse(readFileSync(new URL("../../../skills/starter-packs/work-data-context/0.1.0.json", import.meta.url), "utf8"));
  const method = pack.skills[0].files.find(({ path }: { path: string }) => path === "scripts/extract.cjs");
  expect(pack.skills[0].semanticVersion).toBe("0.1.0");
  expect(Buffer.from(method.contentBase64, "base64")).toEqual(readFileSync(require.resolve(script)));
});

it("extracts exact evidence-backed declarations without exposing unrequested fields", () => {
  const result = run();
  expect(result).toMatchObject({
    status: "pending-review", sourceRefs: [primary.evidence, secondary.evidence], humanReviewRequired: true,
    artifact: {
      rowGrain: { status: "declared", alternatives: [{ value: "daily-total", evidence: [primary.evidence, secondary.evidence] }] },
      timeBasis: { status: "declared", alternatives: [{ value: "period-end-utc", evidence: [primary.evidence, secondary.evidence] }] },
      fields: [{ key: "visit_count", definition: { status: "declared", alternatives: [
        { value: { kind: "integer", unit: "visits", nullable: false }, evidence: [primary.evidence, secondary.evidence] },
      ] } }],
    },
  });
  expect(result.artifact.fields).toHaveLength(1);
  expect(run({ sources: [primary, secondary] })).toEqual(result);
});

it("keeps both conflicting unit and timing declarations with their own evidence", () => {
  const different = { ...secondary, timeBasis: "load-time-utc", fields: [{ ...countField, unit: "sessions" }] };
  const result = run({ sources: [primary, different] });
  expect(result.status).toBe("conflicting-evidence");
  expect(result.artifact.timeBasis).toMatchObject({
    status: "conflicting",
    alternatives: [{ value: "period-end-utc", evidence: [primary.evidence] }, { value: "load-time-utc", evidence: [secondary.evidence] }],
  });
  expect(result.artifact.fields[0]?.definition).toMatchObject({
    status: "conflicting",
    alternatives: [{ value: { unit: "visits" }, evidence: [primary.evidence] }, { value: { unit: "sessions" }, evidence: [secondary.evidence] }],
  });
});

it("exposes incomplete facts without imputing row grain, fields, unit or nullability", () => {
  const result = run({ requestedFields: ["visit_count", "absent"], sources: [{
    ...primary, rowGrain: null, fields: [{ ...countField, unit: null, nullable: null }],
  }] });
  expect(result).toMatchObject({
    status: "needs-evidence",
    artifact: {
      rowGrain: { status: "unknown", alternatives: [] },
      fields: [
        { key: "visit_count", definition: { status: "declared", alternatives: [{ value: { unit: null, nullable: null } }] } },
        { key: "absent", definition: { status: "unknown", alternatives: [] } },
      ],
    },
  });
});

it.each([
  [{ sources: [primary, { ...secondary, scope: { ...scope, projectId: "other" } }] }, "S165_SOURCE_SCOPE_MISMATCH"],
  [{ sources: [primary, { ...secondary, scope: { ...scope, datasetId: "other" } }] }, "S165_SOURCE_SCOPE_MISMATCH"],
  [{ sources: [primary, { ...secondary, evidence: { ...primary.evidence, versionId: "stale" } }] }, "S165_REPEATED_SOURCE"],
  [{ sources: [{ ...primary, fields: [countField, countField] }] }, "S165_DUPLICATE_SOURCE_FIELD"],
  [{ requestedFields: ["visit_count", "visit_count"] }, "S165_DUPLICATE_REQUESTED_FIELD"],
])("rejects incompatible source boundaries (%j)", (changes, code) => {
  expect(() => run(changes)).toThrow(code);
});

it("rejects raw rows and caller assertions of authority", () => {
  expect(() => run({ sources: [{ ...primary, rows: [{ visit_count: 1 }] }] })).toThrow();
  expect(() => run({ authorityVerified: true })).toThrow();
  expect(() => run({ syntheticOnly: false })).toThrow();
});
