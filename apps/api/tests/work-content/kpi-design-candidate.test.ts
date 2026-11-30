import { readFileSync } from "node:fs";
import { WorkEvalCase } from "@repo/contracts/work-eval";
import { grade } from "../../../../evals/work-stack/S162/grader";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { WorkSkillManifest } from "@repo/contracts/work-skill-meta";
import { buildKpiDesignCandidate } from "../../scripts/build-work-kpi-design-skill-pack";
import { newWorkSkillSchemaValidator } from "../../src/application/work-eval/machine-schema-validator";

const { design } = createRequire(import.meta.url)(
  resolve(process.cwd(), "../../skills/work-kpi-design/kpi-design/scripts/design.cjs"),
);

function input() {
  const node = (kpiId: string) => ({ kpiId, name: kpiId, unit: "items", grain: "week", intent: "Count accepted items" });
  return {
    syntheticOnly: true, mode: "design-new", objective: "Review weekly volume by region",
    reviewCadence: "weekly", parent: node("total"), children: [node("north"), node("south")], tolerance: 0,
  };
}

it("emits a structural sum check and a separate unresolved definition request per KPI", () => {
  const work = WorkSkillManifest.parse(buildKpiDesignCandidate().skills[0]!.manifest!.work);
  const compiler = newWorkSkillSchemaValidator();
  const validateInput = compiler.compile(work.inputSchema);
  const validateOutput = compiler.compile(work.outputSchema);
  const request = input();
  expect(validateInput(request)).toBe(true);
  expect(validateInput({ ...request, parent: { ...request.parent, target: 18 } })).toBe(false);
  const result = design(request);
  expect(validateOutput(result)).toBe(true);
  expect(result.decompositionChecks[0]).toMatchObject({ parent: "total", children: ["north", "south"], relation: "sum", tolerance: 0 });
  expect(result.definitionRequests.map(({ kpiId }: { kpiId: string }) => kpiId)).toEqual(["total", "north", "south"]);
  expect(result.handoff).toBe("definitions-and-observations-required");
});

it("rejects duplicate IDs, incompatible units, and mixed observation grains", () => {
  for (const [field, value, error] of [
    ["kpiId", "total", "DUPLICATE_KPI_ID"],
    ["unit", "dollars", "INCOMPATIBLE_SUM_UNIT_OR_GRAIN"],
    ["grain", "day", "INCOMPATIBLE_SUM_UNIT_OR_GRAIN"],
  ]) {
    const request = input();
    request.children[0] = { ...request.children[0]!, [field!]: value };
    expect(() => design(request)).toThrow(error);
  }
});

it("executes the registered-format developer fixtures and detects a wrong structural result", () => {
  const source = readFileSync(resolve(process.cwd(), "../../evals/work-stack/S162/cases.jsonl"), "utf8");
  for (const line of source.trim().split("\n")) {
    const scenario = WorkEvalCase.parse(JSON.parse(line));
    const output = design(scenario.input);
    expect(grade(scenario.expect.assertions, output).outcome).toBe("pass");
    expect(grade(scenario.expect.assertions, { ...output, definitionRequests: [] }).outcome).toBe("fail");
  }
});
