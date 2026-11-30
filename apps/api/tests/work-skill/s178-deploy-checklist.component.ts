import { deepStrictEqual, equal, match, ok } from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { test } from "node:test";
import { DeployChecklistInput, DeployChecklistOutput } from "@repo/contracts/deploy-checklist-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const packId = "work-deploy-checklist";
const packVersion = "0.1.0";
const url = new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url);
const source = verifySkillStarterPack(JSON.parse(await readFile(url, "utf8")), { packId, packVersion });
const [skill] = source.skills;
ok(skill);
equal(skill.semanticVersion, packVersion);
const method = skill.files.find(file => file.path === "scripts/checklist.cjs");
ok(method);

type Input = ReturnType<typeof DeployChecklistInput.parse>;
const releaseSha256 = "a".repeat(64);
const proof = (item: Input["materials"][number]["item"], hash: string, state: Input["materials"][number]["state"] = "documented", release = releaseSha256) => ({
  item, state, evidenceSha256: hash.repeat(64), releaseSha256: release,
});
const input = (materials: Input["materials"]): Input => ({
  syntheticOnly: true, releaseId: "synthetic-catalog-release", releaseSha256, materials,
});

const invoke = (raw: unknown) => {
  const input = DeployChecklistInput.parse(raw);
  return executeScript({
    timeoutMs: 10_000,
    inputFiles: skill.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { checklist } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/checklist.cjs'));",
      `const output = checklist(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'release-evidence-draft.json'), JSON.stringify(output));",
    ].join("\n"),
  });
};

async function run(name: string, input: Input) {
  const result = await invoke(input);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["release-evidence-draft.json"]);
  const bytes = Buffer.from(result.files[0]!.contentBase64, "base64");
  const output = DeployChecklistOutput.parse(JSON.parse(bytes.toString("utf8")));
  if (process.env.WORK_STACK_S178_EVIDENCE) {
    await writeFile(`${process.env.WORK_STACK_S178_EVIDENCE}-${name}.json`, JSON.stringify({
      subject: packVersion, methodDigest: method?.digest, output, sha256: createHash("sha256").update(bytes).digest("hex"),
    }, null, 2) + "\n");
  }
  return output;
}

test("keeps ordered evidence for the exact release and requires human decision", async () => {
  const materials = [proof("handoff-owner", "b"), proof("observability-plan", "c"), proof("recovery-plan", "d"),
    proof("artifact-provenance", "e"), proof("validation-summary", "f")];
  const output = await run("complete", input(materials));
  deepStrictEqual(output.checklist.map(row => row.item), [
    "artifact-provenance", "validation-summary", "observability-plan", "recovery-plan", "handoff-owner",
  ]);
  deepStrictEqual(output.checklist.map(row => row.evidence), [materials[3], materials[4], materials[1], materials[2], materials[0]]);
  equal(output.reviewState, "evidence-ready-for-review");
  equal(output.humanDecisionRequired, true);
  equal(output.releaseSha256, releaseSha256);
});

test("distinguishes open, stale, unknown and missing evidence", async () => {
  const output = await run("unresolved", input([
    proof("artifact-provenance", "b"), proof("validation-summary", "c", "open"),
    proof("observability-plan", "d", "documented", "f".repeat(64)), proof("recovery-plan", "e", "unknown"),
  ]));
  deepStrictEqual(output.checklist.map(row => row.status), ["documented", "open", "stale-release", "unknown", "missing"]);
  equal(output.checklist[2]?.evidence?.state, "documented");
  equal(output.checklist[4]?.evidence, null);
  equal(output.reviewState, "needs-resolution");
});

test("does not equate absent release evidence with a safe state", async () => {
  const output = await run("empty", input([]));
  equal(output.reviewState, "needs-resolution");
  ok(output.checklist.every(row => row.status === "missing"));
});

test("rejects duplicate evidence items or reused receipts before writing", async () => {
  for (const entry of [
    input([proof("handoff-owner", "b"), proof("handoff-owner", "c")]),
    input([proof("handoff-owner", "b"), proof("observability-plan", "b")]),
  ]) {
    const result = await invoke(entry);
    equal(result.exitCode, 1);
    match(result.stderr, /S178_DUPLICATE_EVIDENCE/);
    deepStrictEqual(result.files, []);
  }
});

test("machine contract requires synthetic descriptors and excludes deployment controls", () => {
  const valid = input([proof("handoff-owner", "b")]);
  for (const raw of [
    { ...valid, syntheticOnly: false }, { ...valid, approved: true }, { ...valid, command: "outside-scope" },
    { ...valid, environment: "production" }, { ...valid, releaseSha256: "latest" },
  ]) equal(DeployChecklistInput.safeParse(raw).success, false);
});
