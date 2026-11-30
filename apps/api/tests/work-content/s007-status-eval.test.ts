import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { WorkEvalCase } from "@repo/contracts/work-eval";
import { StatusUpdateCandidateInput, StatusUpdateCandidateOutput } from "@repo/contracts/status-update-candidate";
import { grade } from "../../../../evals/work-stack/S007/grader";

const root = resolve(process.cwd(), "../..");
const script = createRequire(import.meta.url)(
  resolve(root, "skills/work-status-update/status-update/scripts/status.cjs"),
);
const cases = readFileSync(resolve(root, "evals/work-stack/S007/cases.jsonl"), "utf8")
  .trim().split("\n").map(line => WorkEvalCase.parse(JSON.parse(line)));

it.each(cases)("$id matches the declared synthetic result", scenario => {
  const result = StatusUpdateCandidateOutput.parse(script.statusUpdate(StatusUpdateCandidateInput.parse(scenario.input)));
  expect(grade(scenario.expect.assertions, result)).toEqual({ outcome: "pass", reason: null });
  expect(grade(scenario.expect.assertions, { ...result, ruleId: "SR-A8" }).outcome).toBe("fail");
});
