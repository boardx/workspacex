import { deepStrictEqual, equal, match, ok } from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { test } from "node:test";
import { AutomationDesignInput, AutomationDesignOutput } from "@repo/contracts/automation-design-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const packId = "work-automation-design";
const packVersion = "0.1.0";
const url = new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url);
const source = verifySkillStarterPack(JSON.parse(await readFile(url, "utf8")), { packId, packVersion });
const [skill] = source.skills;
ok(skill);
equal(skill.semanticVersion, packVersion);
const method = skill.files.find(file => file.path === "scripts/outline.cjs");
ok(method);

type Input = ReturnType<typeof AutomationDesignInput.parse>;
const proposalSha256 = "a".repeat(64);
const decision = (reviewerRole = "independent-reviewer", version = proposalSha256) => ({
  reviewerRole, proposalSha256: version, decisionId: "synthetic-decision-ref", evidenceRef: "decision-note",
});
const step = (stepId: string, intent: Input["steps"][number]["intent"], reference: Input["steps"][number]["decision"] = null): Input["steps"][number] => ({
  stepId, intent, ownerRole: "case-owner", evidenceRef: "step-note", decision: reference,
});
const input = (steps: Input["steps"]): Input => ({ syntheticOnly: true, scope: "human-governance-draft", proposalSha256, steps });

const invoke = (raw: unknown) => {
  const input = AutomationDesignInput.parse(raw);
  return executeScript({
    timeoutMs: 10_000,
    inputFiles: skill.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { outline } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/outline.cjs'));",
      `const output = outline(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'automation-governance-draft.json'), JSON.stringify(output));",
    ].join("\n"),
  });
};

async function run(name: string, input: Input) {
  const result = await invoke(input);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["automation-governance-draft.json"]);
  const bytes = Buffer.from(result.files[0]!.contentBase64, "base64");
  const output = AutomationDesignOutput.parse(JSON.parse(bytes.toString("utf8")));
  if (process.env.WORK_STACK_S185_EVIDENCE) {
    await writeFile(`${process.env.WORK_STACK_S185_EVIDENCE}-${name}.json`, JSON.stringify({
      subject: packVersion, methodDigest: method?.digest, output, sha256: createHash("sha256").update(bytes).digest("hex"),
    }, null, 2) + "\n");
  }
  return output;
}

test("preserves decision references while keeping the governing decision with people", async () => {
  const steps = [step("capture", "observe"), step("outline", "prepare-draft"),
    step("review", "request-human-review", decision()), step("propose", "propose-external-effect", decision())];
  const output = await run("complete", input(steps));
  equal(output.status, "ready-for-human-review");
  equal(output.humanDecisionRequired, true);
  deepStrictEqual(output.steps, steps.map((item, index) => ({ ...item, reviewRequired: index >= 2, blockers: [] })));
});

test("reports absent, stale, and role-conflicted decision evidence despite a proposal reference", async () => {
  const output = await run("unresolved", input([
    { ...step("capture", "observe"), evidenceRef: null },
    step("request", "request-human-review"),
    step("external", "propose-external-effect", decision("case-owner", "b".repeat(64))),
  ]));
  equal(output.status, "needs-resolution");
  equal(output.steps[2]?.reviewRequired, true);
  deepStrictEqual(output.steps.map(row => row.blockers), [
    ["step-evidence-missing"], ["decision-reference-missing"], ["stale-decision-reference", "reviewer-conflicts-with-owner"],
  ]);
});

test("rejects duplicate step identities before writing", async () => {
  const result = await invoke(input([step("same", "prepare-draft"), step("same", "request-human-review")]));
  equal(result.exitCode, 1);
  match(result.stderr, /S185_DUPLICATE_STEP/);
  deepStrictEqual(result.files, []);
});

test("rejects live automation controls, access changes, and approval claims at the machine contract", () => {
  const draft = input([step("capture", "observe")]);
  for (const raw of [
    { ...draft, syntheticOnly: false }, { ...draft, schedule: "unsupplied" }, { ...draft, accessGrant: "not-a-draft" },
    { ...draft, steps: [{ ...draft.steps[0], connector: "none" }] },
    { ...draft, steps: [{ ...draft.steps[0], decision: { ...decision(), approved: true } }] },
  ]) equal(AutomationDesignInput.safeParse(raw).success, false);
});
