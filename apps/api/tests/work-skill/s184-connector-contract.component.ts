import { deepStrictEqual, equal, match, ok } from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { test } from "node:test";
import { ConnectorDocumentationInput, ConnectorDocumentationOutput } from "@repo/contracts/connector-documentation-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const packId = "work-connector-documentation";
const packVersion = "0.1.0";
const url = new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url);
const source = verifySkillStarterPack(JSON.parse(await readFile(url, "utf8")), { packId, packVersion });
const [skill] = source.skills;
ok(skill);
equal(skill.semanticVersion, packVersion);
const method = skill.files.find(file => file.path === "scripts/document.cjs");
ok(method);

type Input = ReturnType<typeof ConnectorDocumentationInput.parse>;
type Field = Input["sources"][number];
const field = (name: string, type: Field["type"] = "text", evidenceRef: string | null = "fixture"): Field => ({ name, type, evidenceRef });
const target = (name: string, required = true, type: Field["type"] = "text", evidenceRef: string | null = "fixture") =>
  ({ ...field(name, type, evidenceRef), required });
const input = (sources: Input["sources"], destinations: Input["destinations"], mappings: Input["mappings"]): Input => ({
  syntheticOnly: true, scope: "contract-documentation", sources, destinations, mappings,
});

const invoke = (raw: unknown) => {
  const input = ConnectorDocumentationInput.parse(raw);
  return executeScript({
    timeoutMs: 10_000,
    inputFiles: skill.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { document } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/document.cjs'));",
      `const output = document(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'connector-contract-draft.json'), JSON.stringify(output));",
    ].join("\n"),
  });
};

async function run(name: string, input: Input) {
  const result = await invoke(input);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["connector-contract-draft.json"]);
  const bytes = Buffer.from(result.files[0]!.contentBase64, "base64");
  const output = ConnectorDocumentationOutput.parse(JSON.parse(bytes.toString("utf8")));
  if (process.env.WORK_STACK_S184_EVIDENCE) {
    await writeFile(`${process.env.WORK_STACK_S184_EVIDENCE}-${name}.json`, JSON.stringify({
      subject: packVersion, methodDigest: method?.digest, output, sha256: createHash("sha256").update(bytes).digest("hex"),
    }, null, 2) + "\n");
  }
  return output;
}

test("documents exact types and leaves optional unmapped fields separate from defects", async () => {
  const source = field("name");
  const output = await run("mapped", input([source], [target("display-name"), target("note", false)], [{ from: "name", to: "display-name" }]));
  deepStrictEqual(output.destinations.map(row => [row.name, row.sourceFieldName, row.source, row.status]), [
    ["display-name", "name", source, "documented"], ["note", null, null, "optional-unmapped"],
  ]);
  equal(output.status, "ready-for-review");
  equal(output.humanReviewRequired, true);
});

test("reports missing mappings, undeclared sources, unknown/incompatible type and missing evidence distinctly", async () => {
  const output = await run("blocked", input([field("text"), field("unknown", "unknown"), field("missing-note", "text", null)],
    [target("missing"), target("bad-source"), target("bad-type", true, "integer"), target("unknown-type"), target("bad-evidence")], [
      { from: "other", to: "bad-source" }, { from: "text", to: "bad-type" },
      { from: "unknown", to: "unknown-type" }, { from: "missing-note", to: "bad-evidence" },
    ]));
  equal(output.status, "needs-resolution");
  deepStrictEqual(output.destinations.map(row => row.status), [
    "missing-required-mapping", "unknown-source", "type-mismatch", "unknown-type", "missing-evidence",
  ]);
  equal(output.destinations[1]?.sourceFieldName, "other");
  equal(output.destinations[1]?.source, null);
});

test("rejects duplicate or undeclared destination mappings and duplicate declared fields", async () => {
  for (const [raw, reason] of [
    [input([field("a"), field("a")], [target("b")], []), /S184_DUPLICATE_SOURCE_FIELD/],
    [input([field("a")], [target("b"), target("b")], []), /S184_DUPLICATE_DESTINATION_FIELD/],
    [input([field("a")], [target("b")], [{ from: "a", to: "b" }, { from: "a", to: "b" }]), /S184_DUPLICATE_DESTINATION_MAPPING/],
    [input([field("a")], [target("b")], [{ from: "a", to: "c" }]), /S184_UNKNOWN_DESTINATION/],
  ] as const) {
    const result = await invoke(raw);
    equal(result.exitCode, 1);
    match(result.stderr, reason);
    deepStrictEqual(result.files, []);
  }
});

test("rejects actual connector configuration and network or credential fields", () => {
  const valid = input([field("a")], [target("b")], [{ from: "a", to: "b" }]);
  for (const raw of [
    { ...valid, syntheticOnly: false }, { ...valid, endpoint: "outside" }, { ...valid, credential: "example" },
    { ...valid, mappings: [{ ...valid.mappings[0], command: "outside" }] },
  ]) equal(ConnectorDocumentationInput.safeParse(raw).success, false);
});
