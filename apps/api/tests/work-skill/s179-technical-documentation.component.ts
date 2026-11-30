import { deepStrictEqual, equal, match, ok } from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { test } from "node:test";
import { TechnicalDocumentationInput, TechnicalDocumentationOutput } from "@repo/contracts/technical-documentation-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";

const packId = "work-technical-documentation";
const packVersion = "0.1.0";
const url = new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url);
const pack = verifySkillStarterPack(JSON.parse(await readFile(url, "utf8")), { packId, packVersion });
const [skill] = pack.skills;
ok(skill);
equal(skill.semanticVersion, packVersion);
const method = skill.files.find(file => file.path === "scripts/draft.cjs");
ok(method);

type Input = ReturnType<typeof TechnicalDocumentationInput.parse>;
const source = (sourceId: string) => ({ sourceId, version: "1.2.3", sha256: "a".repeat(64) });
const fact = (factId: string, relation: Input["facts"][number]["relation"], evidenceRef: string | null) => ({
  factId, relation, evidenceRef, component: "catalog", counterpart: "store",
});
const input = (facts: Input["facts"], sources: Input["sources"] = [source("s1")]): Input => ({
  syntheticOnly: true, docType: "architecture", audience: "author-team",
  readerTask: "review-component-relationships", locale: "en-US", sources, facts,
  metadata: { owner: "catalog-team", appliesTo: "1.2.3", reviewBy: "on-contract-change" },
});

const invoke = (raw: unknown) => {
  const input = TechnicalDocumentationInput.parse(raw);
  return executeScript({
    timeoutMs: 10_000,
    inputFiles: skill.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { draft } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/draft.cjs'));",
      `const output = draft(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'technical-doc-draft.json'), JSON.stringify(output));",
    ].join("\n"),
  });
};

async function run(name: string, input: Input) {
  const result = await invoke(input);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["technical-doc-draft.json"]);
  const bytes = Buffer.from(result.files[0]!.contentBase64, "base64");
  const output = TechnicalDocumentationOutput.parse(JSON.parse(bytes.toString("utf8")));
  if (process.env.WORK_STACK_S179_EVIDENCE) {
    await writeFile(`${process.env.WORK_STACK_S179_EVIDENCE}-${name}.json`, JSON.stringify({
      subject: packVersion, methodDigest: method?.digest, output, sha256: createHash("sha256").update(bytes).digest("hex"),
    }, null, 2) + "\n");
  }
  return output;
}

test("documents only supplied relationships and preserves exact evidence coordinates", async () => {
  const original = input([fact("f1", "depends-on", "s1"), fact("f2", "reads-from", "s1")]);
  const output = await run("evidenced", original);
  equal(output.status, "draft");
  equal(output.publishReadiness, "ready-for-review");
  equal(output.requiresHumanReview, true);
  deepStrictEqual(output.sourceVersions, original.sources);
  deepStrictEqual(output.sections.map(section => [section.kind, section.content, section.claims[0]?.claimState]), [
    ["high-level-design", "- catalog depends on store. [s1]", "evidenced"],
    ["data-flow", "- catalog reads from store. [s1]", "evidenced"],
  ]);
  equal(output.metadata.verifiedBy, null);
  equal(output.metadata.lastVerifiedAt, null);
});

test("marks missing or unmatched evidence explicitly in Chinese and English", async () => {
  const original = input([fact("f1", "depends-on", "s2"), fact("f2", "writes-to", null)]);
  for (const [locale, marker] of [["en-US", /Unverified/], ["zh-CN", /未核实/]] as const) {
    const output = await run(locale, { ...original, locale });
    equal(output.unverifiedClaimCount, 2);
    for (const section of output.sections) {
      match(section.content, marker);
      equal(section.claims[0]?.claimState, "unverified");
      equal(section.content.includes("[s2]"), false);
    }
  }
});

test("leaves missing freshness and owner information for human resolution", async () => {
  const original = input([fact("f1", "depends-on", "s1")]);
  const output = await run("missing-metadata", { ...original, metadata: { owner: null, appliesTo: null, reviewBy: null } });
  equal(output.publishReadiness, "needs-metadata");
  equal(output.metadata.owner, null);
  equal(output.metadata.reviewBy, null);
  equal(output.metadata.verifiedBy, null);
});

test("rejects duplicated source or claim coordinates before writing", async () => {
  for (const [raw, reason] of [
    [input([fact("f1", "depends-on", "s1")], [source("s1"), source("s1")]), /S179_DUPLICATE_SOURCE/],
    [input([fact("f1", "depends-on", "s1"), fact("f1", "reads-from", "s1")]), /S179_DUPLICATE_FACT/],
  ] as const) {
    const result = await invoke(raw);
    equal(result.exitCode, 1);
    match(result.stderr, reason);
    deepStrictEqual(result.files, []);
  }
});

test("rejects external readers, raw source text and verification or command claims", () => {
  const original = input([fact("f1", "depends-on", "s1")]);
  for (const sample of [
    { ...original, audience: "customer-facing" }, { ...original, docType: "postmortem" }, { ...original, syntheticOnly: false },
    { ...original, sources: [{ ...source("s1"), text: "unstructured raw source" }] },
    { ...original, metadata: { ...original.metadata, verifiedBy: "caller" } },
    { ...original, facts: [{ ...original.facts[0], command: "display-only" }] },
  ]) equal(TechnicalDocumentationInput.safeParse(sample).success, false);
});
