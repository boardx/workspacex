import { deepStrictEqual, equal, match, ok } from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { test } from "node:test";
import { DataStorytellingInput, DataStorytellingOutput } from "@repo/contracts/data-storytelling-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const packId = "work-data-storytelling";
const packVersion = "0.1.0";
const url = new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url);
const source = verifySkillStarterPack(JSON.parse(await readFile(url, "utf8")), { packId, packVersion });
const [skill] = source.skills;
ok(skill);
equal(skill.semanticVersion, packVersion);
const method = skill.files.find(file => file.path === "scripts/story.cjs");
ok(method);

type Input = ReturnType<typeof DataStorytellingInput.parse>;
const row = (resultId: string, value: string | null, unit: Input["inlineResults"][number]["unit"] = "count", denominator?: string) => ({
  resultId, value, unit, source: "fixture-" + resultId, ...(denominator ? { denominator } : {}),
});
const input = (inlineResults: Input["inlineResults"]): Input => ({
  syntheticOnly: true, mode: "ad-hoc", audience: { level: "manager", numeracy: "low", timeBudget: "60s" },
  question: "Synthetic weekly observations", locale: "en-US", format: "narrative-md", inlineResults,
});

const invoke = (raw: unknown) => {
  const input = DataStorytellingInput.parse(raw);
  return executeScript({
    timeoutMs: 10_000,
    inputFiles: skill.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { draft } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/story.cjs'));",
      `const output = draft(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'observation-draft.json'), JSON.stringify(output));",
    ].join("\n"),
  });
};

async function run(name: string, input: Input) {
  const result = await invoke(input);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["observation-draft.json"]);
  const bytes = Buffer.from(result.files[0]!.contentBase64, "base64");
  const output = DataStorytellingOutput.parse(JSON.parse(bytes.toString("utf8")));
  if (process.env.WORK_STACK_S172_EVIDENCE) {
    await writeFile(`${process.env.WORK_STACK_S172_EVIDENCE}-${name}.json`, JSON.stringify({
      subject: packVersion, methodDigest: method?.digest, output, sha256: createHash("sha256").update(bytes).digest("hex"),
    }, null, 2) + "\n");
  }
  return output;
}

test("retains exact figures and sources, while limiting ad-hoc evidence to preliminary observations", async () => {
  const outcome = await run("preliminary", input([row("volume", "0"), row("rate", "12.50", "percent", "40")]));
  equal(outcome.governingMessage.messageKind, "no-conclusion");
  equal(outcome.governingMessage.assertionStrength, "hypothesis");
  deepStrictEqual(outcome.beats.map(beat => [beat.anchor.id, beat.anchor.source, beat.sourceValue, beat.assertionStrength, beat.causalLanguage]), [
    ["volume", "fixture-volume", "0", "preliminary", false],
    ["rate", "fixture-rate", "12.50", "preliminary", false],
  ]);
  match(outcome.rendered, /unverified/);
  match(outcome.rendered, /12\.50 % \(denominator: 40\)/);
  deepStrictEqual(outcome.claimsLedger.map(claim => [claim.beatIndex, claim.anchorRef]), [[1, "volume"], [2, "rate"]]);
  equal(outcome.requiresHumanReview, true);
});

test("reports unknown value, missing ratios and time-budget omissions independently", async () => {
  const outcome = await run("omissions", input([
    row("unknown", null), row("missing-n", "12", "percent"), row("first", "1"), row("second", "2"),
    row("time-budget", "999999999999999999"),
  ]));
  deepStrictEqual(outcome.omissions, [
    { resultId: "unknown", reason: "unknown-value" }, { resultId: "missing-n", reason: "missing-denominator" },
    { resultId: "time-budget", reason: "time-budget" },
  ]);
  deepStrictEqual(outcome.beats.map(beat => beat.sourceValue), ["1", "2"]);
  equal(outcome.rendered.includes("999999999999999999"), false);
});

test("keeps Chinese caveat and emits no numeric claim when everything is missing", async () => {
  const outcome = await run("zh-no-conclusion", { ...input([row("unknown", null)]), locale: "zh-CN" });
  match(outcome.rendered, /未经校验/);
  equal(outcome.beats.length, 0);
  equal(outcome.claimsLedger.length, 0);
  equal(outcome.governingMessage.messageKind, "no-conclusion");
});

test("rejects duplicate result identities before output", async () => {
  const result = await invoke(input([row("same", "1"), row("same", "2")]));
  equal(result.exitCode, 1);
  match(result.stderr, /S172_DUPLICATE_RESULT/);
  deepStrictEqual(result.files, []);
});

test("machine contract rejects external audience and caller asserted approval or causal inference", () => {
  const fixture = input([row("valid", "2")]);
  for (const candidate of [
    { ...fixture, syntheticOnly: false },
    { ...fixture, audience: { ...fixture.audience, level: "external" } },
    { ...fixture, mode: "evidence-readout" },
    { ...fixture, inlineResults: [{ ...fixture.inlineResults[0], allowedAssertion: "establishes" }] },
    { ...fixture, inlineResults: [{ ...fixture.inlineResults[0], claim: "Causes" }] },
  ]) equal(DataStorytellingInput.safeParse(candidate).success, false);
});
