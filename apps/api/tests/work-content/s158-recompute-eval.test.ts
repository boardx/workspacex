import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { WorkEvalCase } from "@repo/contracts/work-eval";
import { DataValidationRecomputeInput, DataValidationRecomputeOutput } from "@repo/contracts/data-validation-recompute";
import { grade } from "../../../../evals/work-stack/S158/grader";

const root = resolve(process.cwd(), "../..");
const script = createRequire(import.meta.url)(
  resolve(root, "skills/work-data-validation-recompute/data-validation/scripts/recompute.cjs"),
);
const cases = readFileSync(resolve(root, "evals/work-stack/S158/cases.jsonl"), "utf8")
  .trim().split("\n").map(line => WorkEvalCase.parse(JSON.parse(line)));

it.each(cases)("$id matches the declared synthetic result", scenario => {
  const result = DataValidationRecomputeOutput.parse(script.recompute(DataValidationRecomputeInput.parse(scenario.input)));
  expect(grade(scenario.expect.assertions, result)).toEqual({ outcome: "pass", reason: null });
  expect(grade(scenario.expect.assertions, { ...result, recomputedValue: 17 }).outcome).toBe("fail");
});
