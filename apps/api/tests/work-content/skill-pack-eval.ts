import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect } from "vitest";
import { runEvalCommand } from "../../src/infrastructure/work-eval/fs-eval-suite";

export async function expectSkillPackEval(repoRoot: string, entity: string) {
  const evalsRoot = mkdtempSync(join(tmpdir(), "skill-pack-eval-"));
  const messages: string[] = [];
  try {
    cpSync(join(repoRoot, "evals/work-stack", entity), join(evalsRoot, entity), { recursive: true });
    const result = await runEvalCommand({
      repoRoot,
      evalsRoot,
      entity,
      out: line => messages.push(line),
      err: line => messages.push(line),
    });
    expect(result.exitCode, messages.join("\n")).toBe(0);
  } finally {
    rmSync(evalsRoot, { recursive: true, force: true });
  }
}
