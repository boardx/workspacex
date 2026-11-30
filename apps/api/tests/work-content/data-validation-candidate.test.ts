import { createRequire } from "node:module";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { WorkSkillManifest } from "@repo/contracts/work-skill-meta";
import { buildDataValidationCandidate } from "../../scripts/build-work-data-validation-skill-pack";
import { newWorkSkillSchemaValidator } from "../../src/application/work-eval/machine-schema-validator";

const { validate } = createRequire(import.meta.url)(
  resolve(process.cwd(), "../../skills/work-data-validation/data-validation/scripts/validate.cjs"),
);

function request(inlineRows: Record<string, unknown>[]) {
  return {
    syntheticOnly: true,
    datasets: [{ datasetId: "synthetic-intake", primaryKey: ["region", "id"], requiredColumns: ["units"], inlineRows }],
  };
}

it("compiles the packaged contract and validates distinct composite primary keys", () => {
  const work = WorkSkillManifest.parse(buildDataValidationCandidate().skills[0]!.manifest!.work);
  const compiler = newWorkSkillSchemaValidator();
  const input = compiler.compile(work.inputSchema);
  const output = compiler.compile(work.outputSchema);
  const data = request([{ region: "A", id: 1, units: 0 }, { region: "B", id: 1, units: 2 }]);
  expect(input(data)).toBe(true);
  expect(input({ ...data, syntheticOnly: false })).toBe(false);
  const result = validate(data);
  expect(output(result)).toBe(true);
  expect(result.gate).toBe("pass");
});

it("counts all duplicate and missing values while limiting row samples", () => {
  const data = request(Array.from({ length: 60 }, () => ({ region: "A", id: 1, units: null })));
  const result = validate(data);
  expect(result.gate).toBe("block");
  expect(result.datasets[0].rules).toEqual([
    { rule: "required-value", column: "units", failureCount: 60, sampleRows: Array.from({ length: 50 }, (_, i) => i + 1) },
    { rule: "primary-key", column: null, failureCount: 59, sampleRows: Array.from({ length: 50 }, (_, i) => i + 2) },
  ]);
});

it("blocks empty rows and missing key cells, and rejects ambiguous declarations", () => {
  expect(validate(request([])).gate).toBe("block");
  expect(validate(request([{ region: "A", units: 1 }])).datasets[0].rules[1].sampleRows).toEqual([1]);
  const data = request([{ region: "A", id: 1, units: 1 }]);
  data.datasets.push(data.datasets[0]!);
  expect(() => validate(data)).toThrow("DUPLICATE_DATASET_OR_COLUMN_DECLARATION");
});
