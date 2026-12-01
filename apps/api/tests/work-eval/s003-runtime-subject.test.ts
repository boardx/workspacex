import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { WorkEvalSuite, type WorkEvalCase } from "@repo/contracts/work-eval";
import { S003_NATIVE_SEARCH_DIGEST } from "../../src/application/research/prepare-s003-research-materials";
import { runLoopbackEval } from "../../src/application/work-eval/eval-runner";
import { FixtureToolbox, mergeFixtures } from "../../src/application/work-eval/fixture-tools";
import { s003EnterpriseSearchLoopback } from "../../src/application/work-eval/loopback-agents";
import { s003RuntimeSubject, type S003EvalRuntime } from "../../src/application/work-eval/s003-runtime-subject";
import { EXIT, runEvalCommand } from "../../src/infrastructure/work-eval/fs-eval-suite";

const repoRoot = new URL("../../../../", import.meta.url).pathname;
const read = (file: string) => readFileSync(new URL(`../../../../evals/work-stack/S003/${file}`, import.meta.url), "utf8");
const suite = WorkEvalSuite.parse(JSON.parse(read("suite.json")));
const evalCase = JSON.parse(read("cases.jsonl").split("\n")[0]!) as WorkEvalCase;
const fixtures = new Map(evalCase.fixtureRefs.map(ref => [ref, JSON.parse(read(`fixtures/${ref}`))]));

async function sampleRun() {
  // Use the existing synthetic fixture subject only to build valid output for the adapter tests.
  const output = await s003EnterpriseSearchLoopback.run(
    evalCase.input as never,
    new FixtureToolbox(mergeFixtures([...fixtures.values()]), suite.toolsUnderTest),
  );
  return {
    runtimeRunId: "synthetic-run",
    versionDigest: S003_NATIVE_SEARCH_DIGEST,
    output,
    journal: { runtimeRunId: "synthetic-run", complete: true, attemptedTools: ["wx_project_read"] },
  };
}

const runCase = (runtime: S003EvalRuntime) => {
  const grade = vi.fn(() => ({ outcome: "pass" as const, reason: null }));
  const report = runLoopbackEval({
    suite, cases: [evalCase], fixtures, grader: { version: suite.graderVersion, grade },
    subject: s003RuntimeSubject(runtime), baseline: null, subjectVersionDigest: S003_NATIVE_SEARCH_DIGEST,
    subjectVersionLabel: "1.0.1-test", suiteDigest: `sha256:${"a".repeat(64)}`,
    fixturesDigest: `sha256:${"b".repeat(64)}`, runId: "s003-test",
  });
  return { grade, report };
};

describe("S003 exact runtime evaluation adapter", () => {
  it("grades the journal returned by the trusted host against the synthetic case scope", async () => {
    const run = vi.fn(sampleRun);
    const { grade, report } = runCase({ run });
    expect((await report).subject).toMatchObject({ passed: 1, total: 1 });
    expect(run).toHaveBeenCalledWith(expect.objectContaining({ allowedTools: suite.toolsUnderTest }));
    expect(grade).toHaveBeenCalledWith(expect.any(Array), expect.any(Object), {
      toolCalls: [{ name: "wx_project_read", kind: "read" }],
    });
  });

  it.each([
    ["wrong version", (run: Awaited<ReturnType<typeof sampleRun>>) => { run.versionDigest = "wrong"; }, "S003_RUNTIME_VERSION_OR_RUN_MISMATCH"],
    ["wrong run", (run: Awaited<ReturnType<typeof sampleRun>>) => { run.journal.runtimeRunId = "another-run"; }, "S003_RUNTIME_JOURNAL_MISMATCH"],
    ["incomplete journal", (run: Awaited<ReturnType<typeof sampleRun>>) => { run.journal.complete = false; }, "S003_RUNTIME_JOURNAL_MISMATCH"],
    ["out-of-scope read", (run: Awaited<ReturnType<typeof sampleRun>>) => { run.journal.attemptedTools = ["unlisted_read"]; }, "outside the evaluation scope"],
  ] as const)("rejects %s without grading", async (_case, alter, reason) => {
    const run = await sampleRun();
    alter(run);
    const { grade, report } = runCase({ run: async () => run });
    expect((await report).subject.results[0]).toMatchObject({ outcome: "error", reason: expect.stringContaining(reason) });
    expect(grade).not.toHaveBeenCalled();
  });

  it.each([
    [false, "independent comparison requires a baseline run"],
    [true, "exact independent comparator registration and matching tool scope"],
  ] as const)("refuses unqualified comparisons before runtime execution (baseline=%s)", async (baseline, message) => {
    const run = vi.fn(sampleRun);
    const errors: string[] = [];
    const result = await runEvalCommand({
      repoRoot, entity: "S003", version: S003_NATIVE_SEARCH_DIGEST, s003Runtime: { run },
      baseline, err: line => errors.push(line),
    });
    expect(result).toMatchObject({ exitCode: EXIT.SUITE_INVALID, reportPath: null });
    expect(errors).toEqual([expect.stringContaining(message)]);
    expect(run).not.toHaveBeenCalled();
  });
});
