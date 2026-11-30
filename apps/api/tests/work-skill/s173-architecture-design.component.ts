import { deepStrictEqual, equal, match, ok } from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { test } from "node:test";
import { ArchitectureDesignInput, ArchitectureDesignOutput } from "@repo/contracts/architecture-design-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const packId = "work-architecture-design";
const packVersion = "0.1.0";
const url = new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url);
const source = verifySkillStarterPack(JSON.parse(await readFile(url, "utf8")), { packId, packVersion });
const [skill] = source.skills;
ok(skill);
equal(skill.semanticVersion, packVersion);
const method = skill.files.find(file => file.path === "scripts/design.cjs");
ok(method);

type Input = ReturnType<typeof ArchitectureDesignInput.parse>;
const part = (id: string, responsibility: Input["components"][number]["responsibility"] = "application", evidenceRef: string | null = "design") => ({
  id, responsibility, evidenceRef,
});
const connection = (dependent: string, prerequisite: string, evidenceRef: string | null = "diagram") => ({
  dependent, prerequisite, evidenceRef,
});
const input = (components: Input["components"], dependencies: Input["dependencies"]): Input => ({
  syntheticOnly: true, intent: "Review the dependency structure of a synthetic product catalog", components, dependencies,
});

const invoke = (raw: unknown) => {
  const input = ArchitectureDesignInput.parse(raw);
  return executeScript({
    timeoutMs: 10_000,
    inputFiles: skill.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { design } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/design.cjs'));",
      `const output = design(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'architecture-draft.json'), JSON.stringify(output));",
    ].join("\n"),
  });
};

async function run(name: string, input: Input) {
  const result = await invoke(input);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["architecture-draft.json"]);
  const bytes = Buffer.from(result.files[0]!.contentBase64, "base64");
  const output = ArchitectureDesignOutput.parse(JSON.parse(bytes.toString("utf8")));
  if (process.env.WORK_STACK_S173_EVIDENCE) {
    await writeFile(`${process.env.WORK_STACK_S173_EVIDENCE}-${name}.json`, JSON.stringify({
      subject: packVersion, methodDigest: method?.digest, output, sha256: createHash("sha256").update(bytes).digest("hex"),
    }, null, 2) + "\n");
  }
  return output;
}

test("reports deterministic prerequisite layers with retained evidence", async () => {
  const fixture = input([part("Reader", "interface"), part("Store", "storage"), part("Cache", "storage"), part("Catalog")],
    [connection("Reader", "Catalog"), connection("Catalog", "Cache"), connection("Catalog", "Store")]);
  const output = await run("layers", fixture);
  deepStrictEqual(output.prerequisiteLayers, [["Cache", "Store"], ["Catalog"], ["Reader"]]);
  deepStrictEqual(output.components, fixture.components);
  deepStrictEqual(output.dependencies, fixture.dependencies);
  equal(output.validation, "ready-for-review");
  equal(output.requiresHumanReview, true);
});

test("unmapped targets and missing evidence are distinct and withhold prerequisite ordering", async () => {
  const output = await run("unmapped", input([part("A", "application", null), part("B")], [connection("A", "Unknown", null)]));
  equal(output.validation, "needs-resolution");
  deepStrictEqual(output.prerequisiteLayers, []);
  deepStrictEqual(output.risks, [
    { code: "component-evidence-missing", componentId: "A" },
    { code: "unmapped-dependency", dependent: "A", prerequisite: "Unknown" },
    { code: "dependency-evidence-missing", dependent: "A", prerequisite: "Unknown" },
  ]);
});

test("preserves a sortable independent component and reports cyclic or blocked components separately", async () => {
  const output = await run("cycle", input([part("A"), part("B"), part("C"), part("Independent")],
    [connection("A", "B"), connection("B", "A"), connection("C", "B")]));
  deepStrictEqual(output.prerequisiteLayers, [["Independent"]]);
  deepStrictEqual(output.risks, [{ code: "dependency-cycle-or-blocked", componentIds: ["A", "B", "C"] }]);
  const self = await run("self", input([part("A")], [connection("A", "A")]));
  equal(self.validation, "needs-resolution");
  deepStrictEqual(self.prerequisiteLayers, []);
});

test("rejects duplicate components or dependencies before writing a draft", async () => {
  for (const [raw, reason] of [
    [input([part("A"), part("A")], []), /S173_DUPLICATE_COMPONENT/],
    [input([part("A"), part("B")], [connection("A", "B"), connection("A", "B")]), /S173_DUPLICATE_DEPENDENCY/],
  ] as const) {
    const result = await invoke(raw);
    equal(result.exitCode, 1);
    match(result.stderr, reason);
    deepStrictEqual(result.files, []);
  }
});

test("rejects production or caller approval fields at the machine contract", () => {
  const valid = input([part("A")], []);
  for (const raw of [
    { ...valid, syntheticOnly: false }, { ...valid, approved: true }, { ...valid, components: [{ ...valid.components[0], id: "?" }] },
  ]) equal(ArchitectureDesignInput.safeParse(raw).success, false);
});
