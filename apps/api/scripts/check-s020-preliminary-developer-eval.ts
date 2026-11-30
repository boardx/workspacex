import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { WorkEvalCase, WorkEvalSuite } from "@repo/contracts/work-eval";
import { ExecutiveBriefingCandidateInput, ExecutiveBriefingMachineCandidateOutput } from "@repo/contracts/executive-briefing-candidate";
import { executeScript } from "../../skill-sandbox/src/execute-script";
import { runLoopbackEval, type EvalGrader } from "../src/application/work-eval/eval-runner";
import { skillContentDigest, verifySkillStarterPack } from "../src/domain/skill/starter-pack";

const packVersion = "0.3.0";
const version = "1.0.3";
const exactDigest = "sha256:770791254f2d9f9b37c1f8e5297200457aaea861e6a93457de1da106a7a7636a";
const sha256 = (value: unknown) => "sha256:" + createHash("sha256").update(JSON.stringify(value)).digest("hex");
const packId = "work-executive-briefing";
const packPath = new URL(`../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url);
const graderVersion = "s020-preliminary-developer-v1";

const draftInput = ExecutiveBriefingCandidateInput.parse({
  mode: "direct-chat", sourceReportRefs: [], requireIndependentSupport: true, question: "What do the synthetic records show?",
  audience: { tier: "self", locale: "en-US" }, lengthBudget: { bodyMax: 120, bodyUnit: "words", blufMaxChars: 160 },
  items: [{ kind: "audited-claim", claimId: "A", text: "The synthetic queues contain 18 entries.",
    allowedAssertion: "preliminary", independentSupportCount: 1, supportClusterIds: ["synthetic"],
    sensitivity: "normal" }],
  requiredCaveats: ["Only the supplied synthetic record is represented."],
});

const assertion = (leadId: string, leadPhrase: string, caveats = draftInput.requiredCaveats, maximum = 120) => ({
  kind: "preliminary-draft", spec: { leadId, leadPhrase, caveats, maximum },
});
const fail = (code: string) => ({ kind: "refusal", spec: { code } });
const cases = WorkEvalCase.array().parse([
  { id: "E12b-slice", title: "One available item stays preliminary", input: draftInput,
    expect: { assertions: [assertion("A", draftInput.items[0]!.text)] } },
  { id: "E17-slice", title: "Preserve a supplied narrower version", input: {
    ...draftInput, items: [{ ...draftInput.items[0], text: "All sites have 18 entries.", partialSupportedVersion: "The central site has 18 entries." }],
  }, expect: { assertions: [assertion("A", "The central site has 18 entries."), { kind: "partial-selected", spec: null }] } },
  { id: "E19-mismatch-slice", title: "Refuse the wrong locale budget unit", input: {
    ...draftInput, lengthBudget: { ...draftInput.lengthBudget, bodyUnit: "cjk-chars" },
  }, expect: { assertions: [fail("S020_INPUT_INVALID")] } },
  { id: "D-budget-fit", title: "Choose the smaller eligible lead and carry the mandatory caveat", input: {
    ...draftInput, lengthBudget: { ...draftInput.lengthBudget, blufMaxChars: 90 },
    items: [{ ...draftInput.items[0], claimId: "long", text: "Synthetic records list " + "multiple distinct service queues ".repeat(5) }, ...draftInput.items],
  }, expect: { assertions: [assertion("A", draftInput.items[0]!.text)] } },
  { id: "D-preserve-caveat", title: "Refuse a budget that would require trimming the caveat", input: {
    ...draftInput, lengthBudget: { ...draftInput.lengthBudget, bodyMax: 5 },
  }, expect: { assertions: [fail("S020_BUDGET_UNSATISFIABLE")] } },
].map(item => ({ ...item, tags: ["functional"], fixtureRefs: [] })));

const grader: EvalGrader = {
  version: graderVersion,
  grade(assertions, raw) {
    const output = ExecutiveBriefingMachineCandidateOutput.parse(raw);
    for (const { kind, spec } of assertions) {
      if (kind === "preliminary-draft") {
        const expected = spec as ReturnType<typeof assertion>["spec"];
        if (output.ok && output.bluf === null && output.keyPoints.length === 1 &&
            output.provisionalLead.refId === expected.leadId && output.provisionalLead.text.endsWith(expected.leadPhrase) &&
            output.stats.bodyLength <= expected.maximum && output.stats.bodyUnit === "words" &&
            JSON.stringify(output.caveats) === JSON.stringify(expected.caveats)) continue;
      } else if (kind === "partial-selected") {
        if (output.ok && output.keyPoints.every(point => point.usedPartialVersion && !point.text.includes("All sites"))) continue;
      } else if (kind === "refusal") {
        if (!output.ok && output.error.code === (spec as { code: string }).code) continue;
      }
      return { outcome: "fail", reason: `Developer assertion failed: ${kind}` };
    }
    return { outcome: "pass", reason: null };
  },
};

/** Executes a developer-only slice. The returned artifact cannot serve as a formal WorkEvalReport. */
export async function checkS020PreliminaryDeveloperEval(rawPack: unknown = JSON.parse(readFileSync(packPath, "utf8"))) {
  const pack = verifySkillStarterPack(rawPack, { packId, packVersion });
  const [skill] = pack.skills;
  if (!skill || pack.skills.length !== 1 || skill.semanticVersion !== version ||
      `sha256:${skillContentDigest(skill)}` !== exactDigest) throw new Error("S020 exact developer subject mismatch");

  const suite = WorkEvalSuite.parse({
    schemaVersion: 1, stableId: "S020", entityKind: "skill", targetVersionRange: version,
    toolsUnderTest: [], baseline: null, mustPassCaseIds: [], caseTimeoutMs: 15_000,
    graderVersion, llmJudge: null,
  });
  const assessment = await runLoopbackEval({
    suite, cases, fixtures: new Map(), grader, baseline: null,
    runId: randomUUID(), subjectVersionDigest: exactDigest, subjectVersionLabel: `skill@${version}`,
    fixturesDigest: sha256(cases.map(item => item.input)), suiteDigest: sha256({ suite, cases }),
    subject: {
      policyVersion: graderVersion, inputSchema: ExecutiveBriefingCandidateInput, outputSchema: ExecutiveBriefingMachineCandidateOutput,
      async run(raw) {
        const input = ExecutiveBriefingCandidateInput.parse(raw);
        const payload = Buffer.from(JSON.stringify(input)).toString("base64");
        const result = await executeScript({
          inputFiles: skill.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
          script: [
            "const fs = require('node:fs'), path = require('node:path');",
            "const { brief } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/brief.cjs'));",
            `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
            "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'brief.json'), JSON.stringify(brief(input)));",
          ].join("\n"), timeoutMs: 5_000,
        });
        const file = result.files[0];
        if (result.exitCode !== 0 || result.files.length !== 1 || file?.name !== "brief.json") {
          throw new Error("S020 packaged developer execution failed");
        }
        return ExecutiveBriefingMachineCandidateOutput.parse(JSON.parse(Buffer.from(file.contentBase64, "base64").toString("utf8")));
      },
    },
  });
  return {
    kind: "developer-only-preliminary-skill-assessment",
    entity: assessment.stableId, version, exactDigest,
    developerSuiteDigest: assessment.suiteDigest, developerInputsDigest: assessment.fixturesDigest,
    developerGraderVersion: graderVersion, results: assessment.subject,
    independentReview: false, comparisonPerformed: false, formalGateDecision: null,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const report = await checkS020PreliminaryDeveloperEval();
  process.stdout.write(JSON.stringify(report, null, 2) + "\n");
  process.exitCode = report.results.passed === report.results.total ? 0 : 1;
}
