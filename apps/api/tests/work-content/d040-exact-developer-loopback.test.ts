import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { DataValidationRecomputeInput, DataValidationRecomputeOutput } from "@repo/contracts/data-validation-recompute";
import { KpiDesignCandidateInput, KpiDesignCandidateOutput } from "@repo/contracts/kpi-design-candidate";
import { WorkEvalCase, WorkEvalSuite } from "@repo/contracts/work-eval";
import { grade as gradeDesign, GRADER_VERSION as designGrader } from "../../../../evals/work-stack/S162/grader";
import { grade as gradeRecompute, GRADER_VERSION as recomputeGrader } from "../../../../evals/work-stack/S158/grader";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { skillContentDigest, verifySkillStarterPack } from "../../src/domain/skill/starter-pack";
import { evalEvidenceDigests } from "../../src/infrastructure/work-eval/fs-eval-suite";

const root = resolve(import.meta.dirname, "../../../..");
const subjects = [
  {
    id: "S162", version: "1.0.1", packId: "work-kpi-design", packVersion: "0.1.0",
    entry: "scripts/design.cjs", method: "design", input: KpiDesignCandidateInput,
    output: KpiDesignCandidateOutput, grade: gradeDesign, graderVersion: designGrader,
  },
  {
    id: "S158", version: "2.0.0", packId: "work-data-validation", packVersion: "0.2.0",
    entry: "scripts/recompute.cjs", method: "recompute", input: DataValidationRecomputeInput,
    output: DataValidationRecomputeOutput, grade: gradeRecompute, graderVersion: recomputeGrader,
  },
] as const;

it("runs both exact D040 developer subjects against ordinary functional and edge cases", async () => {
  const receipts = [];
  for (const subject of subjects) {
    const directory = resolve(root, "evals/work-stack", subject.id);
    const suite = WorkEvalSuite.parse(JSON.parse(readFileSync(resolve(directory, "suite.json"), "utf8")));
    expect(suite).toMatchObject({
      stableId: subject.id, targetVersionRange: `=${subject.version}`, graderVersion: subject.graderVersion,
      baseline: null,
    });
    const cases = readFileSync(resolve(directory, "cases.jsonl"), "utf8").trim()
      .split("\n").map(line => WorkEvalCase.parse(JSON.parse(line)));
    const ordinary = cases.filter(item => item.tags.every(tag => tag === "functional" || tag === "edge"));
    expect(ordinary.map(item => item.id)).toEqual(suite.mustPassCaseIds);

    const pack = verifySkillStarterPack(JSON.parse(readFileSync(resolve(
      root, "skills/starter-packs", subject.packId, `${subject.packVersion}.json`,
    ), "utf8")), subject);
    const [skill] = pack.skills;
    if (!skill || pack.skills.length !== 1) throw new Error(`expected one ${subject.id} skill`);
    expect(skill.semanticVersion).toBe(subject.version);
    const records = [];
    for (const item of ordinary) {
      const payload = Buffer.from(JSON.stringify(subject.input.parse(item.input))).toString("base64");
      const execution = await executeScript({
        inputFiles: skill.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
        script: [
          "const fs = require('node:fs'), path = require('node:path');",
          `const method = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, '${subject.entry}'));`,
          `const request = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
          `fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'result.json'), JSON.stringify(method.${subject.method}(request)));`,
        ].join("\n"),
        timeoutMs: 5_000,
      });
      expect(execution.exitCode, execution.stderr).toBe(0);
      expect(execution.timedOut).toBe(false);
      expect(execution.files.map(file => file.name)).toEqual(["result.json"]);
      const bytes = Buffer.from(execution.files[0]!.contentBase64, "base64");
      const output = subject.output.parse(JSON.parse(bytes.toString("utf8")));
      const grade = subject.grade(item.expect.assertions, output);
      expect(grade).toEqual({ outcome: "pass", reason: null });
      records.push({
        caseId: item.id, ...grade, exitCode: execution.exitCode,
        artifactSha256: createHash("sha256").update(bytes).digest("hex"), output,
      });
    }
    receipts.push({
      stableId: subject.id, version: subject.version, versionDigest: `sha256:${skillContentDigest(skill)}`,
      ...evalEvidenceDigests(directory), graderVersion: subject.graderVersion, records,
    });
  }
  if (process.env.WORK_STACK_D040_DEV_EVIDENCE) {
    writeFileSync(process.env.WORK_STACK_D040_DEV_EVIDENCE, JSON.stringify({
      scope: "developer-only exact package subprocess; no live authorization, Chat, or handoff execution",
      independentReview: false, baseline: null, formalGateDecision: null, receipts,
    }, null, 2) + "\n");
  }
}, 30_000);
