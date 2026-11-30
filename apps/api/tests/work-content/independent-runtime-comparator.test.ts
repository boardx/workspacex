import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, it, vi } from "vitest";
import {
  independentComparatorDigest, resolveIndependentRuntimeComparator,
  type IndependentRuntimeComparatorRegistration,
} from "../../src/application/work-eval/independent-runtime-comparator";
import { S086_VERSION_DIGEST } from "../../src/application/work-eval/s086-runtime-subject";
import { evalEvidenceDigests, EXIT, runEvalCommand } from "../../src/infrastructure/work-eval/fs-eval-suite";

const tools = ["wx_knowledge_read", "wx_project_read"];
const identity: IndependentRuntimeComparatorRegistration = {
  stableId: "S086", subjectVersionDigest: S086_VERSION_DIGEST,
  suiteDigest: "sha256:" + "a".repeat(64), fixturesDigest: "sha256:" + "b".repeat(64),
  graderVersion: "test-grader", policyVersion: "registered-test-comparator", toolIds: tools,
};
const comparator = { policyVersion: identity.policyVersion, run: vi.fn(async () => ({ reached: true })) };
const register = (registration: IndependentRuntimeComparatorRegistration = identity) => ({
  registration, registrationDigest: independentComparatorDigest(registration), agent: comparator,
});

it("requires a complete exact registration, canonical checksum and parity before composing a runner", () => {
  expect(resolveIndependentRuntimeComparator(identity, tools, [...tools].reverse(), register())).toBe(comparator);
  expect(resolveIndependentRuntimeComparator(identity, tools, tools)).toBeNull();
  expect(resolveIndependentRuntimeComparator(identity, tools, tools.slice(0, 1), register())).toBeNull();
  expect(resolveIndependentRuntimeComparator(identity, [tools[0]!, tools[0]!], tools, register())).toBeNull();

  for (const field of ["stableId", "subjectVersionDigest", "suiteDigest", "fixturesDigest", "graderVersion"] as const) {
    const mismatched = register({ ...identity, [field]: "other" });
    expect(resolveIndependentRuntimeComparator(identity, tools, tools, mismatched), field).toBeNull();
  }
  expect(resolveIndependentRuntimeComparator(identity, tools, tools, { ...register(), registrationDigest: "sha256:" + "0".repeat(64) })).toBeNull();
  expect(resolveIndependentRuntimeComparator(identity, tools, tools, register({ ...identity, policyVersion: "other" }))).toBeNull();
  expect(resolveIndependentRuntimeComparator(identity, tools, tools, register({ ...identity, toolIds: ["wx_project_list"] }))).toBeNull();
});

it("the existing evaluator refuses a runtime comparison without registration and dispatches a matching local test double", async () => {
  const repoRoot = resolve(__dirname, "../../../..");
  const temp = mkdtempSync(join(tmpdir(), "runtime-comparator-"));
  try {
    const suite = join(temp, "S086");
    mkdirSync(suite);
    const casePath = join(repoRoot, "evals/work-stack/S086/cases.jsonl");
    const firstCase = JSON.parse(readFileSync(casePath, "utf8").split("\n").find(line => line.trim())!);
    writeFileSync(join(suite, "cases.jsonl"), JSON.stringify({
      ...firstCase, fixtureRefs: [], expect: { assertions: [{ kind: "functional", spec: null }] },
    }));
    writeFileSync(join(suite, "suite.json"), JSON.stringify({
      schemaVersion: 1, stableId: "S086", entityKind: "skill", targetVersionRange: "0.1.0",
      toolsUnderTest: tools, baseline: { kind: "generic-agent-same-tools", tools },
      mustPassCaseIds: [], caseTimeoutMs: 5_000, llmJudge: null, graderVersion: identity.graderVersion,
    }));
    writeFileSync(join(suite, "grader.ts"), `export const GRADER_VERSION = "${identity.graderVersion}";
      export function grade() { return { outcome: "fail", reason: "No qualification from a test fixture" }; }`);
    const runtime = vi.fn(async () => { throw new Error("No real runtime in this test"); });
    const cmd = {
      repoRoot, evalsRoot: temp, entity: "S086", version: S086_VERSION_DIGEST,
      out: () => undefined, err: vi.fn(), baseline: true, runtimes: { S086: { run: runtime } },
    };
    const missing = await runEvalCommand(cmd);
    expect(missing).toEqual({ exitCode: EXIT.SUITE_INVALID, report: null, reportPath: null });
    expect(runtime).not.toHaveBeenCalled();

    const fakeComparator = { ...comparator, run: vi.fn(async () => ({ testOnly: true })) };
    const registration = { ...identity, ...evalEvidenceDigests(suite) };
    const admitted = await runEvalCommand({
      ...cmd, independentComparators: { S086: { ...register(registration), agent: fakeComparator } },
    });
    expect(admitted.exitCode).toBe(EXIT.CASE_FAILED_OR_ERROR);
    expect(admitted.report?.baseline?.results[0]).toMatchObject({ outcome: "fail", reason: "No qualification from a test fixture" });
    expect(admitted.report?.subject.results[0]?.outcome).toBe("error");
    expect(fakeComparator.run).toHaveBeenCalledTimes(1);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});
