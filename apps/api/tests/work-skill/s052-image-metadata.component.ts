import { deepStrictEqual, equal, ok, throws } from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { ImageMetadataInput, ImageMetadataOutput } from "@repo/contracts/image-metadata-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const packId = "work-image-metadata";
const packVersion = "0.1.0";
const raw = await readFile(new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url), "utf8");
const [skill] = verifySkillStarterPack(JSON.parse(raw), { packId, packVersion }).skills;
ok(skill);

async function sandbox(rawInput: unknown) {
  const input = ImageMetadataInput.parse(rawInput);
  const result = await executeScript({
    timeoutMs: 10_000, inputFiles: skill!.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { review } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/review.cjs'));",
      `const output = review(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'image-metadata-draft.json'), JSON.stringify(output));",
    ].join("\n"),
  });
  return result;
}
async function run(rawInput: unknown) {
  const result = await sandbox(rawInput);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["image-metadata-draft.json"]);
  return ImageMetadataOutput.parse(JSON.parse(Buffer.from(result.files[0]!.contentBase64, "base64").toString()));
}
const base = { syntheticOnly: true, scope: "offline-image-metadata", maxPayloadBytes: 100 };
const image = (id: string, role: string, alt: string | null, payloadBytes: number | null, evidenceRef: string | null = id) =>
  ({ id, role, alt, payloadBytes, evidenceRef });
test("checks inclusive size budget and distinguishes decorative vs informative alt requirements", async () => {
  const output = await run({ ...base, images: [
    image("art", "decorative", "", 100), image("chart", "informative", " ", 101),
    image("ornament", "decorative", "swirl", 60),
  ] });
  deepStrictEqual(output.findings.map(row => [row.text, row.payload]), [
    ["appropriate-form", "within-budget"], ["informative-alt-missing", "above-budget"], ["decorative-alt-nonempty", "within-budget"],
  ]);
  equal(output.humanReviewRequired, true);
});
test("leaves unknown attributes and unsourced data marked unknown", async () => {
  const output = await run({ ...base, images: [image("partial", "informative", null, 100), image("missing", "decorative", "", 300, null)] });
  deepStrictEqual(output.findings.map(row => [row.text, row.payload]), [["unknown", "within-budget"], ["unknown", "unknown"]]);
});
test("rejects ambiguous identities and fetch controls", async () => {
  const item = image("same", "decorative", "", 25);
  const invalid = await sandbox({ ...base, images: [item, item] });
  ok(invalid.exitCode !== 0);
  deepStrictEqual(invalid.files, []);
  throws(() => ImageMetadataInput.parse({ ...base, images: [item], fetch: true }));
});
