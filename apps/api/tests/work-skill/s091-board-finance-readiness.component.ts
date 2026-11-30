import { deepStrictEqual, equal, match, ok } from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { test } from "node:test";
import { BoardFinanceReadinessInput, BoardFinanceReadinessOutput } from "@repo/contracts/board-finance-readiness-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const packId = "work-board-finance-pack";
const packVersion = "0.1.0";
const url = new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url);
const source = verifySkillStarterPack(JSON.parse(await readFile(url, "utf8")), { packId, packVersion });
const [skill] = source.skills;
ok(skill);
equal(skill.semanticVersion, packVersion);
const method = skill.files.find(file => file.path === "scripts/readiness.cjs");
ok(method);

type Input = ReturnType<typeof BoardFinanceReadinessInput.parse>;
const month = "2026-10";
const currency = "USD" as const;
const receipt = <S extends "S079" | "S085" | "S081">(stableId: S) => ({
  stableId, month, currency, trialRunId: stableId + "-trial", versionId: stableId + "-exact-version", sha256: "a".repeat(64),
});
const input = (): Input => ({ syntheticOnly: true, month, currency, sections: {
  operating: { receipt: receipt("S079"), resultMinorUnits: "100" },
  variance: { receipt: receipt("S085"), deltaMinorUnits: "0" },
  liquidity: { receipt: receipt("S081"), minimumBalanceMinorUnits: "0" },
} });

const invoke = (raw: unknown) => {
  const input = BoardFinanceReadinessInput.parse(raw);
  return executeScript({
    timeoutMs: 10_000,
    inputFiles: skill.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { readiness } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/readiness.cjs'));",
      `const output = readiness(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'board-finance.json'), JSON.stringify(output));",
    ].join("\n"),
  });
};

async function run(name: string, input: Input) {
  const result = await invoke(input);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["board-finance.json"]);
  const bytes = Buffer.from(result.files[0]!.contentBase64, "base64");
  const output = BoardFinanceReadinessOutput.parse(JSON.parse(bytes.toString("utf8")));
  if (process.env.WORK_STACK_S091_EVIDENCE) {
    await writeFile(`${process.env.WORK_STACK_S091_EVIDENCE}-${name}.json`, JSON.stringify({
      subject: packVersion, methodDigest: method?.digest, output, sha256: createHash("sha256").update(bytes).digest("hex"),
    }, null, 2) + "\n");
  }
  return output;
}

test("keeps all precise section receipts and records availability for human review only", async () => {
  const original = input();
  const output = await run("available", original);
  equal(output.validation, "available-for-review");
  equal(output.requiresHumanReview, true);
  deepStrictEqual(Object.values(output.sections).map(section => section.status), Array(3).fill("available-for-review"));
  deepStrictEqual(Object.values(output.sections).map(section => section.receipt),
    Object.values(original.sections).map(section => section?.receipt));
});

test("separates missing source, unknown result and observed follow-up", async () => {
  const original = input();
  const output = await run("mixed", { ...original, sections: {
    operating: null,
    variance: { ...original.sections.variance!, deltaMinorUnits: null },
    liquidity: { ...original.sections.liquidity!, minimumBalanceMinorUnits: "-10" },
  } });
  equal(output.validation, "needs-follow-up");
  deepStrictEqual(Object.values(output.sections).map(section => [section.status, section.observedMinorUnits]), [
    ["missing-source", null], ["unknown-result", null], ["needs-follow-up", "-10"],
  ]);
  equal(output.sections.operating.receipt, null);
  deepStrictEqual(output.sections.variance.receipt, original.sections.variance?.receipt);
});

test("flags negative operating results and even exact minor-unit variance differences", async () => {
  const original = input();
  const output = await run("observed-risk", { ...original, sections: {
    ...original.sections,
    operating: { ...original.sections.operating!, resultMinorUnits: "-1" },
    variance: { ...original.sections.variance!, deltaMinorUnits: "9999999999999999999" },
  } });
  equal(output.sections.operating.status, "needs-follow-up");
  equal(output.sections.variance.observedMinorUnits, "9999999999999999999");
  equal(output.sections.variance.status, "needs-follow-up");
});

test("rejects conflicting currency, month or repeated trial identity before artifact creation", async () => {
  const base = input();
  const variance = base.sections.variance!;
  for (const [patch, reason] of [
    [{ currency: "CNY" }, /S091_SOURCE_CONTEXT_MISMATCH/],
    [{ month: "2026-09" }, /S091_SOURCE_CONTEXT_MISMATCH/],
    [{ trialRunId: base.sections.operating!.receipt.trialRunId }, /S091_DUPLICATE_SOURCE_TRIAL/],
  ] as const) {
    const result = await invoke({ ...base, sections: { ...base.sections, variance: { ...variance, receipt: { ...variance.receipt, ...patch } } } });
    equal(result.exitCode, 1);
    match(result.stderr, reason);
    deepStrictEqual(result.files, []);
  }
});

test("requires the exact type-specific versioned receipt and rejects caller approval claims", () => {
  const base = input();
  const variance = base.sections.variance!;
  for (const patch of [{ stableId: "S079" }, { versionId: "" }, { sha256: "wrong" }, { approved: true }]) {
    const raw = { ...base, sections: { ...base.sections, variance: { ...variance, receipt: { ...variance.receipt, ...patch } } } };
    equal(BoardFinanceReadinessInput.safeParse(raw).success, false);
  }
});
