import { deepStrictEqual, equal, match, ok } from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { test } from "node:test";
import { FunctionalTriageInput, FunctionalTriageOutput } from "@repo/contracts/functional-triage-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const packId = "work-functional-triage";
const packVersion = "0.1.0";
const url = new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url);
const source = verifySkillStarterPack(JSON.parse(await readFile(url, "utf8")), { packId, packVersion });
const [skill] = source.skills;
ok(skill);
equal(skill.semanticVersion, packVersion);
const method = skill.files.find(file => file.path === "scripts/triage.cjs");
ok(method);

type Input = ReturnType<typeof FunctionalTriageInput.parse>;
type Observation = Input["observations"][number];
const matches = "matches-expectation";
const differs = "differs-from-expectation";
const observation = (checkId: string, baseline: Observation["baseline"], candidate: Observation["candidate"]): Observation => ({
  checkId, area: "ordering", baseline, candidate, baselineEvidence: "baseline-observation", candidateEvidence: "candidate-observation",
});
const input = (observations: Input["observations"]): Input => ({ syntheticOnly: true, scope: "offline-functional-qa", observations });

const invoke = (raw: unknown) => {
  const input = FunctionalTriageInput.parse(raw);
  return executeScript({
    timeoutMs: 10_000,
    inputFiles: skill.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { triage } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/triage.cjs'));",
      `const output = triage(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'functional-triage-draft.json'), JSON.stringify(output));",
    ].join("\n"),
  });
};

async function run(name: string, input: Input) {
  const result = await invoke(input);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["functional-triage-draft.json"]);
  const bytes = Buffer.from(result.files[0]!.contentBase64, "base64");
  const output = FunctionalTriageOutput.parse(JSON.parse(bytes.toString("utf8")));
  if (process.env.WORK_STACK_S176_EVIDENCE) {
    await writeFile(`${process.env.WORK_STACK_S176_EVIDENCE}-${name}.json`, JSON.stringify({
      subject: packVersion, methodDigest: method?.digest, output, sha256: createHash("sha256").update(bytes).digest("hex"),
    }, null, 2) + "\n");
  }
  return output;
}

test("classifies observed functional differences without a cause conclusion", async () => {
  const output = await run("differences", input([
    observation("candidate-only", matches, differs), observation("both", differs, differs),
    observation("baseline-only", differs, matches), observation("neither", matches, matches),
  ]));
  deepStrictEqual(output.observations.map(row => row.disposition), [
    "candidate-only-difference", "both-differ", "baseline-only-difference", "both-match",
  ]);
  equal(output.validation, "observations-ready-for-review");
  equal(output.cause, "not-determined");
  equal(output.requiresHumanReview, true);
});

test("retains missing baseline and candidate evidence separately from differences", async () => {
  const output = await run("gaps", input([
    observation("unknown-baseline", "unknown", differs),
    { ...observation("no-candidate-source", matches, differs), candidateEvidence: null },
    { ...observation("neither-source", matches, matches), baselineEvidence: null, candidateEvidence: null },
  ]));
  equal(output.validation, "needs-evidence");
  deepStrictEqual(output.observations.map(row => [row.disposition, row.gaps]), [
    ["evidence-missing", ["baseline"]], ["evidence-missing", ["candidate"]], ["evidence-missing", ["baseline", "candidate"]],
  ]);
  equal(output.observations[1]?.candidate, differs);
});

test("rejects duplicate observations before saving a draft", async () => {
  const result = await invoke(input([observation("same", matches, matches), observation("same", differs, differs)]));
  equal(result.exitCode, 1);
  match(result.stderr, /S176_DUPLICATE_CHECK/);
  deepStrictEqual(result.files, []);
});

test("validates the limited functional scope and rejects execution inputs or external targets", () => {
  const valid = input([observation("ordering", matches, differs)]);
  for (const raw of [
    { ...valid, syntheticOnly: false }, { ...valid, scope: "security-triage" }, { ...valid, target: "outside" },
    { ...valid, command: "untrusted" }, { ...valid, observations: [{ ...valid.observations[0], area: "external-target" }] },
  ]) equal(FunctionalTriageInput.safeParse(raw).success, false);
});
