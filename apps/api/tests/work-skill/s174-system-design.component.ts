import { deepStrictEqual, equal, match, ok } from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { test } from "node:test";
import { SystemDesignInput, SystemDesignOutput } from "@repo/contracts/system-design-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const packId = "work-system-design";
const packVersion = "0.1.0";
const url = new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url);
const source = verifySkillStarterPack(JSON.parse(await readFile(url, "utf8")), { packId, packVersion });
const [skill] = source.skills;
ok(skill);
equal(skill.semanticVersion, packVersion);
const method = skill.files.find(file => file.path === "scripts/document.cjs");
ok(method);

type Input = ReturnType<typeof SystemDesignInput.parse>;
const requirement = (requirementId: string, evidenceRef: string | null = "scope-note") => ({
  requirementId, statement: "Review the synthetic catalog requirement", evidenceRef,
});
const iface = (interfaceId: string, effect: Input["interfaces"][number]["effect"] = "read", contractRef: string | null = "contract") => ({
  interfaceId, consumer: "catalog-view", provider: "catalog-service", effect, contractRef,
});
const mapping = (requirementId: string, interfaceId: string, rationaleRef: string | null = "design-rationale") => ({
  requirementId, interfaceId, rationaleRef,
});
const input = (requirements: Input["requirements"], interfaces: Input["interfaces"], mappings: Input["mappings"]): Input => ({
  syntheticOnly: true, intent: "Review a bounded synthetic catalog interface plan", requirements, interfaces, mappings,
});

const invoke = (raw: unknown) => {
  const input = SystemDesignInput.parse(raw);
  return executeScript({
    timeoutMs: 10_000,
    inputFiles: skill.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { document } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/document.cjs'));",
      `const output = document(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'system-design-draft.json'), JSON.stringify(output));",
    ].join("\n"),
  });
};

async function run(name: string, input: Input) {
  const result = await invoke(input);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["system-design-draft.json"]);
  const bytes = Buffer.from(result.files[0]!.contentBase64, "base64");
  const output = SystemDesignOutput.parse(JSON.parse(bytes.toString("utf8")));
  if (process.env.WORK_STACK_S174_EVIDENCE) {
    await writeFile(`${process.env.WORK_STACK_S174_EVIDENCE}-${name}.json`, JSON.stringify({
      subject: packVersion, methodDigest: method?.digest, output, sha256: createHash("sha256").update(bytes).digest("hex"),
    }, null, 2) + "\n");
  }
  return output;
}

test("links requirements and interfaces both ways without changing their declared semantics", async () => {
  const reqs = [requirement("R1"), requirement("R2")];
  const interfaces = [iface("I1"), iface("I2", "write")];
  const mappings = [mapping("R1", "I1"), mapping("R2", "I1"), mapping("R2", "I2")];
  const output = await run("linked", input(reqs, interfaces, mappings));
  equal(output.validation, "ready-for-review");
  equal(output.requiresHumanReview, true);
  deepStrictEqual(output.requirements.map(row => row.interfaceIds), [["I1"], ["I1", "I2"]]);
  deepStrictEqual(output.interfaces.map(row => row.requirementIds), [["R1", "R2"], ["R2"]]);
  deepStrictEqual(output.interfaces.map(row => [row.effect, row.contractRef]), [["read", "contract"], ["write", "contract"]]);
  deepStrictEqual(output.mappings, mappings.map(item => ({ ...item, status: "documented" })));
});

test("keeps missing evidence and contracts, unknown effects and dangling mappings distinct", async () => {
  const output = await run("unresolved", input([requirement("R1", null), requirement("R2")],
    [iface("I1", "unknown", null), iface("I2")],
    [mapping("R1", "I1", null), mapping("R1", "Unknown"), mapping("External", "I2")]));
  equal(output.validation, "needs-resolution");
  deepStrictEqual(output.requirements.map(row => row.blockers), [
    ["missing-requirement-evidence", "unresolved-interface"], ["no-interface-mapping"],
  ]);
  deepStrictEqual(output.interfaces.map(row => row.blockers), [
    ["missing-interface-contract", "unknown-effect"], ["no-requirement-mapping"],
  ]);
  deepStrictEqual(output.mappings.map(row => row.status), ["missing-rationale", "unresolved-reference", "unresolved-reference"]);
});

test("keeps interface-less proposals as unfinished drafts", async () => {
  const output = await run("no-interface", input([requirement("R1")], [], []));
  deepStrictEqual(output.interfaces, []);
  equal(output.validation, "needs-resolution");
  deepStrictEqual(output.requirements[0]?.blockers, ["no-interface-mapping"]);
});

test("rejects duplicate requirements, interfaces or mappings before writing", async () => {
  for (const [raw, reason] of [
    [input([requirement("R1"), requirement("R1")], [], []), /S174_DUPLICATE_REQUIREMENT/],
    [input([requirement("R1")], [iface("I1"), iface("I1")], []), /S174_DUPLICATE_INTERFACE/],
    [input([requirement("R1")], [iface("I1")], [mapping("R1", "I1"), mapping("R1", "I1")]), /S174_DUPLICATE_MAPPING/],
  ] as const) {
    const result = await invoke(raw);
    equal(result.exitCode, 1);
    match(result.stderr, reason);
    deepStrictEqual(result.files, []);
  }
});

test("rejects production use, asserted approval and external execution metadata", () => {
  const valid = input([requirement("R1")], [iface("I1")], [mapping("R1", "I1")]);
  for (const raw of [
    { ...valid, syntheticOnly: false }, { ...valid, approved: true },
    { ...valid, interfaces: [{ ...valid.interfaces[0], effect: "execute" }] },
  ]) equal(SystemDesignInput.safeParse(raw).success, false);
});
