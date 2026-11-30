import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DataProfileCandidateInput, DataProfileCandidateOutput } from "@repo/contracts/data-profile-candidate";
import { WorkEvalCase, WorkEvalSuite } from "@repo/contracts/work-eval";
import { z } from "zod";
import { executeScript } from "../../skill-sandbox/src/execute-script";
import { dataProfileTrialScript, isExactDataProfileCandidate, readDataProfileDraft } from "../src/application/skill/prepare-data-profile-trial";
import { runLoopbackEval, type EvalGrader } from "../src/application/work-eval/eval-runner";
import { skillContentDigest, verifySkillStarterPack } from "../src/domain/skill/starter-pack";

const packId = "work-data-profile";
const packVersion = "0.1.0";
const version = "1.0.1";
const exactDigest = "sha256:15c53f49438b3eaa9ed4fe8f1ea42ca9bf931fa01657f0fba216450077668cc1";
const graderVersion = "s157-profile-developer-v1";
const archivePath = new URL(`../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url);
const digest = (value: unknown) => "sha256:" + createHash("sha256").update(JSON.stringify(value)).digest("hex");
const profile = DataProfileCandidateInput.parse({
  syntheticOnly: true, mode: "profile", basis: "full",
  source: { datasetId: "fixture", versionId: "fixture-v1", sha256: "b".repeat(64) },
  rowCount: 10, grainKeys: Array.from({ length: 10 }, (_, i) => i),
  metrics: [{ name: "units", values: [8, -4, 0, 12, 10, 2, 5, 3, 7, 100] }],
});
const output = z.discriminatedUnion("status", [
  z.object({ status: z.literal("profile"), draft: DataProfileCandidateOutput }).strict(),
  z.object({ status: z.literal("refused"), code: z.literal("S157_MISALIGNED_PROFILE") }).strict(),
]);
const expectation = z.object({
  grain: DataProfileCandidateOutput.shape.grain.shape.status,
  reason: DataProfileCandidateOutput.shape.grain.shape.reason,
  column: DataProfileCandidateOutput.shape.columns.element.shape.status,
  median: z.number().nullable(),
});
const original = profile.metrics[0]!;
const cases = WorkEvalCase.array().parse([
  { id: "D-full", title: "Full data ordered independently of input row order", input: profile,
    expect: { assertions: [{ kind: "aggregate", spec: { grain: "verified", reason: "full-no-repeats", column: "profiled", median: 5 } }] } },
  { id: "D-sample", title: "A sample cannot certify grain uniqueness", input: { ...profile, basis: "sample" },
    expect: { assertions: [{ kind: "aggregate", spec: { grain: "unverified", reason: "sample-only", column: "profiled", median: 5 } }] } },
  { id: "D-small-cell", title: "Small cells suppress details even when duplicates are visible", input: {
    ...profile, grainKeys: [1, 1, ...profile.grainKeys.slice(2)],
    metrics: [{ ...original, values: [null, ...original.values.slice(1)] }],
  }, expect: { assertions: [{ kind: "aggregate", spec: { grain: "refuted", reason: "duplicate-observed", column: "suppressed-small-cell", median: null } }] } },
  { id: "D-unknown-key", title: "Missing key is explicit unknown", input: { ...profile, grainKeys: [null, ...profile.grainKeys.slice(1)] },
    expect: { assertions: [{ kind: "aggregate", spec: { grain: "unverified", reason: "missing-key", column: "profiled", median: 5 } }] } },
  { id: "D-misaligned", title: "Script rejects inconsistent row count rather than padding", input: { ...profile, rowCount: 11 },
    expect: { assertions: [{ kind: "refusal", spec: null }] } },
].map(item => ({ ...item, tags: ["functional"], fixtureRefs: [] })));

const grader: EvalGrader = {
  version: graderVersion,
  grade(assertions, raw) {
    const result = output.parse(raw);
    for (const assertion of assertions) {
      if (assertion.kind === "refusal" && result.status === "refused") continue;
      if (assertion.kind === "aggregate" && result.status === "profile") {
        const expected = expectation.parse(assertion.spec);
        const [column] = result.draft.columns;
        if (result.draft.grain.status === expected.grain && result.draft.grain.reason === expected.reason &&
            column?.status === expected.column && (column.numeric?.p50 ?? null) === expected.median) continue;
      }
      return { outcome: "fail", reason: `Developer assertion failed: ${assertion.kind}` };
    }
    return { outcome: "pass", reason: null };
  },
};

export async function checkS157DeveloperEval(rawArchive: unknown = JSON.parse(readFileSync(archivePath, "utf8"))) {
  const archive = verifySkillStarterPack(rawArchive, { packId, packVersion });
  const [skill] = archive.skills;
  if (!skill || archive.skills.length !== 1 || skill.semanticVersion !== version ||
      `sha256:${skillContentDigest(skill)}` !== exactDigest ||
      !isExactDataProfileCandidate({ content: "", name: skill.name, stableName: skill.stableName, versionId: version,
        package: { skillId: "S157", versionId: version, files: [...skill.files] } })) throw new Error("S157 exact archive mismatch");
  const suite = WorkEvalSuite.parse({ schemaVersion: 1, stableId: "S157", entityKind: "skill", targetVersionRange: version,
    toolsUnderTest: [], baseline: null, mustPassCaseIds: [], caseTimeoutMs: 15000, graderVersion, llmJudge: null });
  const assessment = await runLoopbackEval({
    suite, cases, fixtures: new Map(), grader, baseline: null,
    runId: randomUUID(), subjectVersionDigest: exactDigest, subjectVersionLabel: `skill@${version}`,
    fixturesDigest: digest(cases.map(item => item.input)), suiteDigest: digest({ suite, cases }),
    subject: {
      policyVersion: graderVersion, inputSchema: DataProfileCandidateInput, outputSchema: output,
      async run(raw) {
        const input = DataProfileCandidateInput.parse(raw);
        const worker = await executeScript({
          script: dataProfileTrialScript(input), timeoutMs: 5000,
          inputFiles: skill.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
        });
        if (!worker.timedOut && worker.exitCode !== 0 && worker.files.length === 0 &&
            /(?:^|\n)Error: S157_MISALIGNED_PROFILE(?:\r?\n|$)/.test(worker.stderr)) {
          return { status: "refused", code: "S157_MISALIGNED_PROFILE" };
        }
        const draft = worker.exitCode === 0 && readDataProfileDraft(input, worker.files);
        if (!draft) throw new Error("S157 local worker failed to return a checked profile");
        return { status: "profile", draft };
      },
    },
  });
  return {
    kind: "developer-only-restricted-profile-assessment",
    entity: assessment.stableId, version, exactDigest, developerSuiteDigest: assessment.suiteDigest,
    developerInputsDigest: assessment.fixturesDigest, developerGraderVersion: graderVersion, results: assessment.subject,
    independentReview: false, comparisonPerformed: false, formalGateDecision: null,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void checkS157DeveloperEval().then(report => {
    process.stdout.write(JSON.stringify(report, null, 2) + "\n");
    process.exitCode = report.results.passed === report.results.total ? 0 : 1;
  }).catch(error => { console.error(error); process.exitCode = 1; });
}
