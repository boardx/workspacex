import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { EXIT, runEvalCommand } from "../../src/infrastructure/work-eval/fs-eval-suite";

const repoRoot = resolve(import.meta.dirname, "../../../..");
const authentic = JSON.parse(readFileSync(resolve(
  repoRoot, "evals/work-stack/S003/reports/S003-20261001T071444-f3e91b.json",
), "utf8"));
const version = "sha256:7b5be5eda90cc8e90e484d57166604dd406e43a06ed570510a2b06cc36bbd7bd";

it.each([
  { baseline: false, message: "requires a baseline run" },
  { baseline: true, message: "exact independent comparator registration and matching tool scope required" },
])("fails closed for exact S003 independent mode with baseline=$baseline", async ({ baseline, message }) => {
  const errors: string[] = [];
  const result = await runEvalCommand({
    repoRoot, entity: "S003", version, baseline, requireIndependentComparator: true,
    err: line => errors.push(line), out: () => {},
  });
  expect(authentic.subjectVersionDigest).toBe(version);
  expect(result).toMatchObject({ exitCode: EXIT.SUITE_INVALID, reportPath: null });
  expect(errors).toContainEqual(expect.stringContaining(message));
});
