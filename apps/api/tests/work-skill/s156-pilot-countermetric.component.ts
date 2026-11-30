import { preparePilotCountermetricTrial } from "../../src/application/skill/prepare-pilot-countermetric-trial";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { toOrgId } from "../../src/domain/org-id";
import { deepStrictEqual, equal, ok, throws } from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { PilotCountermetricInput, PilotCountermetricOutput } from "@repo/contracts/pilot-countermetric-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";
import { newWorkSkillSchemaValidator } from "../../src/application/work-eval/machine-schema-validator";
import { parse } from "yaml";

const packId = "work-pilot-countermetric";
const packVersion = "1.0.1";
const raw = await readFile(new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url), "utf8");
const [skill] = verifySkillStarterPack(JSON.parse(raw), { packId, packVersion }).skills;
ok(skill);

async function sandbox(rawInput: unknown) {
  const input = PilotCountermetricInput.parse(rawInput);
  const result = await executeScript({
    timeoutMs: 10_000, inputFiles: skill!.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
    script: [
      "const fs = require('node:fs'), path = require('node:path');",
      "const { review } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/review.cjs'));",
      `const output = review(${JSON.stringify(input)});`,
      "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'pilot-countermetric-draft.json'), JSON.stringify(output));",
    ].join("\n"),
  });
  return result;
}
async function run(rawInput: unknown) {
  const result = await sandbox(rawInput);
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["pilot-countermetric-draft.json"]);
  return PilotCountermetricOutput.parse(JSON.parse(Buffer.from(result.files[0]!.contentBase64, "base64").toString()));
}
const metric = (direction: string, baseline: number | null, observed: number | null, sourceRef: string) =>
  ({ direction, baseline, observed, sourceRef });
const base = { syntheticOnly: true, mode: "review-pilot", pilotId: "pilot",
  primary: metric("higher-better", 10, 13, "primary-capture"),
  counter: metric("lower-better", 4, 5, "counter-capture"),
};
test("rejects the standardization check when primary improves but countermetric worsens", async () => {
  const output = await run(base);
  deepStrictEqual([output.primary.directionalDelta, output.counter?.directionalDelta], [3,-1]);
  equal(output.observation, "counter-metric-worse");
  equal(output.meetsStandardizeIf, false);
  equal(output.humanDecisionRequired, true);
});
test("keeps missing data unknown and favorable arithmetic pending a real decision", async () => {
  const missing = await run({ ...base, counter: null });
  equal(missing.observation, "insufficient-data");
  equal(missing.meetsStandardizeIf, "cannot-assess");
  const favorable = await run({ ...base, counter: metric("lower-better", 4, 0, "counter-capture") });
  equal(favorable.counter?.directionalDelta, 4);
  equal(favorable.observation, "review-checks-met");
  equal(favorable.meetsStandardizeIf, "cannot-assess");
});
test("compiles immutable strict package schemas and refuses approval fields", async () => {
  const manifest = skill!.files.find(file => file.path === "SKILL.md");
  ok(manifest);
  const frontMatter = Buffer.from(manifest.contentBase64, "base64").toString("utf8").match(/^---\n([\s\S]*?)\n---\n/);
  ok(frontMatter);
  const { metadata: { work } } = parse(frontMatter[1]!);
  equal(skill!.semanticVersion, "1.0.1");
  const checkInput = newWorkSkillSchemaValidator().compile(work.inputSchema);
  equal(checkInput(base), true);
  equal(checkInput({ ...base, approved: true }), false);
  const checkOutput = newWorkSkillSchemaValidator().compile(work.outputSchema);
  equal(checkOutput(await run(base)), true);
});

function frozenFixture() {
  const actor = { orgId: toOrgId("synthetic"), userId: "member", projectId: "project" };
  const coordinates = { processKey: "intake", planInstanceRef: "frozen-plan", pilotId: "pilot",
    baselineWindow: "before", pilotWindow: "after" };
  function source(role: "primary" | "counter", fields = {}) {
    const metric = role === "primary" ? base.primary : base.counter;
    const { direction, baseline, observed } = metric;
    const bytes = Buffer.from(JSON.stringify({ ...coordinates, kind: "s156-paired-observations-v1",
      syntheticOnly: true, role, direction, baseline, observed, ...fields }));
    const sha256 = versionContentHash([computeContentHash(bytes)]);
    const versionId = `source-${role}`;
    return { bytes, ref: { versionId, sha256 }, metadata: {
      artifactId: `artifact-${role}`, versionId, contentHash: sha256, sizeBytes: bytes.length,
    } };
  }
  function prepare(primary = source("primary"), counter: ReturnType<typeof source> | null = source("counter"),
      patch: Record<string, unknown> = {}) {
    return preparePilotCountermetricTrial({ readCurrentBytes: async (org, user, project, locator) => {
      if (org !== actor.orgId || user !== actor.userId || project !== actor.projectId) throw Error("denied");
      const found = [primary, counter].find(item => item?.ref.versionId === locator.versionId);
      if (!found || found.ref.sha256 !== locator.expectedSha256) throw Error("expired");
      return found;
    } }, actor, JSON.stringify({ compatibility: "S156-project-paired-pilot-v1", projectId: actor.projectId,
      ...coordinates, primary: primary.ref, counter: counter?.ref ?? null, ...patch }));
  }
  return { prepare, source };
}

test("runs the immutable skill from currently authorized, separate paired source artifacts", async () => {
  const { prepare } = frozenFixture();
  const bound = await prepare();
  ok(bound);
  equal(bound.binding.planInstanceRef, "frozen-plan");
  deepStrictEqual([bound.binding.primary.artifactId, bound.binding.counter?.artifactId],
    ["artifact-primary", "artifact-counter"]);
  const output = await run(bound.input);
  equal(output.observation, "counter-metric-worse");
  equal(output.counter?.sourceRef, `source-${bound.binding.counter?.sha256}`);
  const incomplete = await prepare(undefined, null);
  ok(incomplete);
  equal((await run(incomplete.input)).meetsStandardizeIf, "cannot-assess");
});

test("rejects changed plan/window, swapped roles, wrong digest and another project", async () => {
  const { prepare, source } = frozenFixture();
  equal(await prepare(source("primary", { planInstanceRef: "unrelated" })), null);
  equal(await prepare(undefined, source("counter", { baselineWindow: "other-period" })), null);
  equal(await prepare(source("primary", { role: "counter" })), null);
  equal(await prepare(undefined, null, { primary: { ...source("primary").ref, sha256: "0".repeat(64) } }), null);
  equal(await prepare(undefined, null, { projectId: "another-project" }), null);
  equal(await prepare(undefined, null, { primary: { ...source("primary").ref, observed: 999 } }), null);
});
