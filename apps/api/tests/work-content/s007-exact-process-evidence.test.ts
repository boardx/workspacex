import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { StatusUpdateCandidateInput, StatusUpdateCandidateOutput } from "@repo/contracts/status-update-candidate";
import { WorkEvalCase } from "@repo/contracts/work-eval";
import { grade, GRADER_VERSION } from "../../../../evals/work-stack/S007/grader";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { skillContentDigest, verifySkillStarterPack } from "../../src/domain/skill/starter-pack";
import { evalEvidenceDigests, skillPackageVersion } from "../../src/infrastructure/work-eval/fs-eval-suite";

const root = resolve(import.meta.dirname, "../../../..");
const suiteDir = resolve(root, "evals/work-stack/S007");

it("grades the exact S007 1.0.1 package bytes through the local process executor", async () => {
  const pack = verifySkillStarterPack(
    JSON.parse(readFileSync(resolve(root, "skills/starter-packs/work-status-update/0.1.0.json"), "utf8")),
    { packId: "work-status-update", packVersion: "0.1.0" },
  );
  expect(pack.skills).toHaveLength(1);
  const [skill] = pack.skills;
  expect(skill!.semanticVersion).toBe("1.0.1");
  const digest = `sha256:${skillContentDigest(skill!)}`;
  const source = skillPackageVersion(resolve(root, "skills/work-status-update/status-update/SKILL.md"));
  expect(source).toEqual({ label: "skill@1.0.1", digest });
  const cases = readFileSync(resolve(suiteDir, "cases.jsonl"), "utf8").trim()
    .split("\n").map(line => WorkEvalCase.parse(JSON.parse(line)));
  expect(cases.map(item => item.id)).toEqual([
    "WithinTolerance", "BeyondTolerance", "MissingDueDate", "UnverifiedClosure", "StaleEvidence",
  ]);
  const records = [];

  for (const item of cases) {
    const input = Buffer.from(JSON.stringify(StatusUpdateCandidateInput.parse(item.input))).toString("base64");
    const execution = await executeScript({
      inputFiles: skill!.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
      script: [
        "const fs = require('node:fs'), path = require('node:path');",
        "const method = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/status.cjs'));",
        `const input = JSON.parse(Buffer.from('${input}', 'base64').toString('utf8'));`,
        "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'status.json'), JSON.stringify(method.statusUpdate(input)));",
      ].join("\n"),
      timeoutMs: 5_000,
    });
    expect(execution.exitCode, execution.stderr).toBe(0);
    expect(execution.timedOut).toBe(false);
    expect(execution.files.map(file => file.name)).toEqual(["status.json"]);
    const bytes = Buffer.from(execution.files[0]!.contentBase64, "base64");
    const output = StatusUpdateCandidateOutput.parse(JSON.parse(bytes.toString("utf8")));
    const result = grade(item.expect.assertions, output);
    expect(result).toEqual({ outcome: "pass", reason: null });
    records.push({
      id: item.id, ...result, exitCode: execution.exitCode,
      artifactSha256: createHash("sha256").update(bytes).digest("hex"), output,
    });
  }

  if (process.env.WORK_STACK_R103_S007_EVIDENCE) {
    writeFileSync(process.env.WORK_STACK_R103_S007_EVIDENCE, JSON.stringify({
      scope: "developer-only exact package and fixture regression in the L2 sandbox",
      stableId: "S007", semanticVersion: skill!.semanticVersion, versionDigest: digest,
      ...evalEvidenceDigests(suiteDir), graderVersion: GRADER_VERSION,
      independentReview: false, baseline: null, formalGateDecision: null,
      records,
    }, null, 2) + "\n");
  }
}, 30_000);
