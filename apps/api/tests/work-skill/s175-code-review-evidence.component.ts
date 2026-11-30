import { deepStrictEqual, equal, match, ok } from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { test } from "node:test";
import { CodeReviewEvidenceInput, CodeReviewEvidenceOutput } from "@repo/contracts/code-review-evidence-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const packId = "work-code-review-evidence";
const packVersion = "0.1.0";
const url = new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url);
const source = verifySkillStarterPack(JSON.parse(await readFile(url, "utf8")), { packId, packVersion });
const [skill] = source.skills;
ok(skill);
equal(skill.semanticVersion, packVersion);
const method = skill.files.find(file => file.path === "scripts/trace.cjs");
ok(method);

type Input = ReturnType<typeof CodeReviewEvidenceInput.parse>;
const revisionSha256 = "a".repeat(64);
const check = (checkId: string, area: Input["requiredChecks"][number]["area"] = "public-behavior") => ({ checkId, area });
const receipt = (checkId: string, outcome: Input["receipts"][number]["outcome"], hash: string, revision = revisionSha256) => ({
  checkId, outcome, receiptSha256: hash.repeat(64), revisionSha256: revision,
});
const input = (requiredChecks: Input["requiredChecks"], receipts: Input["receipts"]): Input => ({
  syntheticOnly: true, changeId: "catalog-filter", revisionSha256, requiredChecks, receipts,
});

const invoke = (raw: unknown) => {
  const input = CodeReviewEvidenceInput.parse(raw);
  return executeScript({
    timeoutMs: 10_000,
    inputFiles: skill.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { trace } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/trace.cjs'));",
      `const output = trace(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'functional-review-draft.json'), JSON.stringify(output));",
    ].join("\n"),
  });
};

async function run(name: string, input: Input) {
  const result = await invoke(input);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["functional-review-draft.json"]);
  const bytes = Buffer.from(result.files[0]!.contentBase64, "base64");
  const output = CodeReviewEvidenceOutput.parse(JSON.parse(bytes.toString("utf8")));
  if (process.env.WORK_STACK_S175_EVIDENCE) {
    await writeFile(`${process.env.WORK_STACK_S175_EVIDENCE}-${name}.json`, JSON.stringify({
      subject: packVersion, methodDigest: method?.digest, output, sha256: createHash("sha256").update(bytes).digest("hex"),
    }, null, 2) + "\n");
  }
  return output;
}

test("keeps ordered checks and exact source references when ready for human review", async () => {
  const required = [check("stable-response"), check("old-client", "compatibility")];
  const receipts = [receipt("old-client", "pass", "c"), receipt("stable-response", "pass", "b")];
  const output = await run("ready", input(required, receipts));
  equal(output.reviewState, "evidence-ready-for-review");
  equal(output.humanDecisionRequired, true);
  equal(output.revisionSha256, revisionSha256);
  deepStrictEqual(output.checks, [
    { ...required[0], status: "pass", receipt: receipts[1] },
    { ...required[1], status: "pass", receipt: receipts[0] },
  ]);
});

test("separates fail, not-run, missing and stale rather than treating any as pass", async () => {
  const output = await run("unresolved", input([check("failure", "error-handling"), check("not-run"), check("missing"), check("stale")],
    [receipt("failure", "fail", "b"), receipt("not-run", "not-run", "c"), receipt("stale", "pass", "d", "e".repeat(64))]));
  equal(output.reviewState, "needs-resolution");
  deepStrictEqual(output.checks.map(item => item.status), ["fail", "not-run", "missing-receipt", "stale-revision"]);
  equal(output.checks[2]?.receipt, null);
  equal(output.checks[3]?.receipt?.outcome, "pass");
});

test("keeps a required but not-yet-supplied receipt missing", async () => {
  const output = await run("no-receipts", input([check("catalog-render")], []));
  equal(output.reviewState, "needs-resolution");
  equal(output.checks[0]?.status, "missing-receipt");
});

test("refuses duplicated and undeclared receipt coordinates before writing", async () => {
  const a = check("a");
  const b = check("b");
  for (const [raw, reason] of [
    [input([a, a], []), /S175_DUPLICATE_REQUIRED_CHECK/],
    [input([a], [receipt("b", "pass", "c")]), /S175_UNKNOWN_CHECK_RECEIPT/],
    [input([a, b], [receipt("a", "pass", "b"), receipt("b", "pass", "b")]), /S175_DUPLICATE_RECEIPT/],
  ] as const) {
    const result = await invoke(raw);
    equal(result.exitCode, 1);
    match(result.stderr, reason);
    deepStrictEqual(result.files, []);
  }
});

test("rejects approval and external execution fields in the machine contract", () => {
  const valid = input([check("catalog-render")], []);
  for (const raw of [
    { ...valid, syntheticOnly: false }, { ...valid, approved: true }, { ...valid, command: "unknown" },
    { ...valid, revisionSha256: "main" },
  ]) equal(CodeReviewEvidenceInput.safeParse(raw).success, false);
});
