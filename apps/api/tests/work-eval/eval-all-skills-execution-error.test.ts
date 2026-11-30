import { afterEach, expect, it } from "vitest";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { FsBatchEntityEvaluator, runAllSkillsCommand } from "../../src/infrastructure/work-eval/all-skills-eval";
import { cleanupFixtures, goodRepo, quiet } from "./gates-fixture";
afterEach(cleanupFixtures);
it("a failed current execution cannot reuse prior gate counts or hide its missing report", async () => {
  const root = goodRepo();
  const evaluator = new FsBatchEntityEvaluator({ repoRoot: root });
  expect((await evaluator.evaluate("S003", { baseline: true })).reportPath).not.toBeNull();
  rmSync(join(root, "evals/work-stack/S003/cases.jsonl"));
  const current = await evaluator.evaluate("S003", { baseline: true });
  expect(current.reportPath).toBeNull();
  expect(current.status).toBeNull();
  expect(current.error).toContain("evaluation did not produce a report");
  const batch = await runAllSkillsCommand({ repoRoot: root, baseline: true, writeBack: false, ...quiet });
  expect(batch.exitCode).not.toBe(0);
  expect(batch.summary?.totals).toMatchObject({ skills: 1, g5Pass: 0, errors: 1 });
});

it("binds a batch gate status to the actual report even when a different report sorts newer", async () => {
  const root = goodRepo();
  const evaluator = new FsBatchEntityEvaluator({ repoRoot: root });
  const prior = await evaluator.evaluate("S003", { baseline: true });
  expect(prior.reportPath).not.toBeNull();
  expect(prior.status?.gates.find(gate => gate.gate === "G5")?.outcome).toBe("pass");

  // Temporary fixture simulates archived evidence with a later timestamp than this invocation.
  const path = join(root, prior.reportPath!);
  const stored = JSON.parse(readFileSync(path, "utf8"));
  writeFileSync(path, JSON.stringify({ ...stored, finishedAt: "2099-01-01T00:00:00.000Z" }));

  const current = await evaluator.evaluate("S003", { baseline: false });
  expect(current.reportPath).not.toBe(prior.reportPath);
  expect(current.status).toBeNull();
  expect(current.error).toContain("current evaluation report is not the selected exact gate evidence");
});
