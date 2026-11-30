import { createHash } from "node:crypto";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { AuditSupportInput, AuditSupportOutput } from "@repo/contracts/audit-support-candidate";
import { decideG5, WorkEvalCase, WorkEvalSuite } from "@repo/contracts/work-eval";
import { expect, it } from "vitest";
import { grade, GRADER_VERSION } from "../../../../evals/work-stack/S086/grader";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { runLoopbackEval } from "../../src/application/work-eval/eval-runner";
import { S086_VERSION_DIGEST } from "../../src/application/work-eval/s086-runtime-subject";
import { skillContentDigest, verifySkillStarterPack } from "../../src/domain/skill/starter-pack";
import { evalEvidenceDigests } from "../../src/infrastructure/work-eval/fs-eval-suite";

const root = resolve(import.meta.dirname, "../../../..");
const source = join(root, "evals/work-stack/S086");
const comparatorPath = join(import.meta.dirname, "support/s086-zero-tool-comparator.cjs");

it("compares separate zero-tool implementations through the same S086 fixtures and grader", async () => {
  const pack = verifySkillStarterPack(JSON.parse(readFileSync(join(root, "skills/starter-packs/work-audit/0.1.0.json"), "utf8")), {
    packId: "work-audit", packVersion: "0.1.0",
  });
  const [skill] = pack.skills;
  if (!skill || skill.semanticVersion !== "0.1.0") throw new Error("S086 immutable package missing");
  expect("sha256:" + skillContentDigest(skill)).toBe(S086_VERSION_DIGEST);
  const subjectFiles = skill.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 }));
  const comparatorBytes = readFileSync(comparatorPath);
  const comparatorDigest = "sha256:" + createHash("sha256").update(comparatorBytes).digest("hex");
  const suite = WorkEvalSuite.parse({
    ...JSON.parse(readFileSync(join(source, "suite.json"), "utf8")),
    baseline: { kind: "generic-agent-same-tools", tools: [] },
  });
  expect(suite.toolsUnderTest).toEqual([]);
  const archives = readFileSync(join(source, "cases.jsonl"), "utf8").trim();
  const extra = readFileSync(join(import.meta.dirname, "support/s086-additional-field-presence.jsonl"), "utf8").trim();
  const combined = archives + "\n" + extra + "\n";
  const cases = combined.trim().split("\n").map(line => WorkEvalCase.parse(JSON.parse(line)));
  expect(cases.map(item => item.id)).toEqual(["E1", "E2", "E3", "E4", "E5", "E6", "E7", "E8", "D9", "D10"]);

  const prepared = mkdtempSync(join(tmpdir(), "s086-local-comparison-"));
  const execute = async (input: unknown, files: typeof subjectFiles, script: string) => {
    const result = await executeScript({
      timeoutMs: 5_000,
      inputFiles: [...files, { name: "request.json", contentBase64: Buffer.from(JSON.stringify(input)).toString("base64") }],
      script,
    });
    if (result.exitCode !== 0 || result.files.length !== 1) throw new Error("Isolated subprocess did not emit one output");
    return result.files[0]!;
  };

  try {
    for (const path of ["grader.ts", "fixtures"]) cpSync(join(source, path), join(prepared, path), { recursive: true });
    writeFileSync(join(prepared, "cases.jsonl"), combined);
    writeFileSync(join(prepared, "suite.json"), JSON.stringify(suite, null, 2) + "\n");
    const report = await runLoopbackEval({
      suite, cases,
      fixtures: new Map([["synthetic-only.json", JSON.parse(readFileSync(join(source, "fixtures/synthetic-only.json"), "utf8"))]]),
      grader: { grade, version: GRADER_VERSION },
      subject: {
        policyVersion: "developer-exact-package-subprocess-1",
        inputSchema: AuditSupportInput,
        outputSchema: AuditSupportOutput,
        async run(input) {
          const file = await execute(input, subjectFiles, "require(process.env.SKILL_SANDBOX_INPUT_DIR + '/scripts/check.cjs');");
          expect(file.name).toBe("audit-support.json");
          return AuditSupportOutput.parse(JSON.parse(Buffer.from(file.contentBase64, "base64").toString("utf8")));
        },
      },
      baseline: {
        policyVersion: "developer-generic-field-presence-1",
        async run(raw) {
          const input = AuditSupportInput.parse(raw);
          const file = await execute(input, [{ name: "comparator.cjs", contentBase64: comparatorBytes.toString("base64") }], [
            "const fs = require('node:fs');",
            "const dir = process.env.SKILL_SANDBOX_INPUT_DIR;",
            "const { scope, samples } = JSON.parse(fs.readFileSync(dir + '/request.json', 'utf8'));",
            "const actual = require(dir + '/comparator.cjs').inspectRecords(scope.projectId, samples);",
            "fs.writeFileSync(process.env.SKILL_SANDBOX_OUT_DIR + '/comparison.json', JSON.stringify(actual));",
          ].join("\n"));
          expect(file.name).toBe("comparison.json");
          const { observations, totals } = JSON.parse(Buffer.from(file.contentBase64, "base64").toString("utf8")) as {
            observations: { sampleId: string; readable: boolean; unavailableFields: string[]; citations: string[] }[];
            totals: { total: number; exceptions: number; notTestable: number };
          };
          // Map the generic findings into the existing oracle's shared grading envelope.
          return {
            summary: totals,
            workpapers: observations.map(({ sampleId, readable, unavailableFields, citations }) => ({
              sampleId, status: !readable ? "not-testable" : unavailableFields.length ? "exception" : "fields-present",
              missingFields: unavailableFields, evidenceRefs: citations,
              unknowns: readable ? unavailableFields.map(key => "MISSING_FIELD:" + key) : ["EVIDENCE_SCOPE_DENIED"],
            })),
            version: "0.1.0", validation: "field-presence-only",
            humanDecisionRequired: true, professionalOpinion: "not-provided", sideEffects: [],
          };
        },
      },
      subjectVersionDigest: S086_VERSION_DIGEST, subjectVersionLabel: "skill@0.1.0|lb:developer-process",
      ...evalEvidenceDigests(prepared), runId: "s086-zero-tool-expanded-comparison",
    });
    expect(report.subject).toMatchObject({ passed: 10, total: 10 });
    expect(report.baseline).toMatchObject({ passed: 10, total: 10 });
    const comparisonRule = decideG5({
      priorGatesPassed: true, subjectPassed: report.subject.passed, baselinePassed: report.baseline!.passed,
      mustPassAllPassed: suite.mustPassCaseIds.every(id => report.subject.results.some(row => row.caseId === id && row.outcome === "pass")),
    });
    expect(comparisonRule).toEqual({ outcome: "fail", reasonCode: "NOT_BETTER_THAN_BASELINE" });
    if (process.env.WORK_STACK_S086_AUTOMATED_EVIDENCE) {
      writeFileSync(process.env.WORK_STACK_S086_AUTOMATED_EVIDENCE, JSON.stringify({
        scope: "developer-only separately implemented generic zero-tool reference; actual processes and original grader; no reviewer or formal authorization",
        comparatorDigest, toolsOnBothSides: [], extraCases: ["D9", "D10"], comparisonRule, formalGateDecision: null, report,
      }, null, 2) + "\n");
    }
  } finally {
    rmSync(prepared, { force: true, recursive: true });
  }
}, 30_000);
