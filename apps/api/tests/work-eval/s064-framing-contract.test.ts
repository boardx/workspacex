import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { FixtureToolbox, mergeFixtures } from "../../src/application/work-eval/fixture-tools";
import type { LoopbackCaseInput } from "../../src/application/work-eval/loopback-agents";
import { newWorkSkillSchemaValidator } from "../../src/application/work-eval/machine-schema-validator";
import { s064ProblemFramingLoopback } from "../../src/application/work-eval/s064-loopback";
import type { FrameSnapshot } from "../../src/application/work-eval/s064-types";
import { parseWorkSkillManifest } from "../../src/domain/skill/work-skill-manifest";

const skillFile = resolve(__dirname, "../../../../skills/work-product/problem-framing/SKILL.md");
const parsed = parseWorkSkillManifest(skillFile, readFileSync(skillFile, "utf8"));
if (parsed.kind !== "valid") throw new Error("S064 manifest failed to parse.");
const validator = newWorkSkillSchemaValidator();
const inputValidator = validator.compile(parsed.manifest.inputSchema);
const outputValidator = validator.compile(parsed.manifest.outputSchema);
const request = { rawInput: "审批页加一个一键催办按钮", locale: "zh-CN" };
const run = (input: Record<string, unknown>, fixtures: unknown[] = []) => s064ProblemFramingLoopback.run(
  input as LoopbackCaseInput, new FixtureToolbox(mergeFixtures(fixtures), ["wx_knowledge_read"]),
);

it("E7 rejects inline Finding bodies and assertion ceiling overrides before execution", () => {
  const ref = { skill: "S063", synthesisId: "synth-mobile" };
  expect(inputValidator({ ...request, synthesisRefs: [ref] })).toBe(true);
  expect(inputValidator({ ...request, synthesisRefs: [{ ...ref, findingId: "F3", ceiling: "state" }] })).toBe(false);
  expect(inputValidator({ ...request, findingId: "F3", ceiling: "state" })).toBe(false);
});

it("E11 rejects a KPI target or an acceptance status attached to an otherwise valid frame", async () => {
  const output = await run(request);
  expect(outputValidator(output)).toBe(true);
  expect(outputValidator({ ...output, kpiTarget: "留存+5%" })).toBe(false);
  expect(outputValidator({ ...output, status: "accepted" })).toBe(false);
});

it("uses the authorized prior snapshot for a choice and preserves the version chain", async () => {
  const result = await run(request);
  const snapshot = result as unknown as FrameSnapshot;
  expect(result).toMatchObject({ status: "needs-choice", version: 1 });
  const fixture = { documents: [{
    sourceId: snapshot.frameId, versionId: "v1", title: "Synthetic frame", body: "Synthetic request",
    framingArtifact: { kind: "frame", value: snapshot },
  }] };
  const revised = await run({ ...request, previousFrameId: snapshot.frameId, chosenProblemIndex: 1 }, [fixture]);
  expect(outputValidator(revised)).toBe(true);
  expect(revised).toMatchObject({ status: "draft", version: 2, previousFrameId: snapshot.frameId });
  expect(revised.frameId).not.toBe(snapshot.frameId);
  expect(revised.statement).toContain(snapshot.strippedSolution?.impliedProblems[1]);
});
