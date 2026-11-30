import { deepStrictEqual, equal, ok } from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { test } from "node:test";
import { BoundDatasetCleanupOutput } from "@repo/contracts/dataset-cleanup-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { executeQueuedTrialRuns, type ExecuteTrialRunDeps } from "../../src/application/skill/execute-trial-run";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { toOrgId } from "../../src/domain/org-id";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";
import {
  datasetCleanupTrialScript, isExactDatasetCleanupSourceCandidate, prepareDatasetCleanupTrial,
} from "../../src/application/skill/prepare-dataset-cleanup-trial";

const actor = { orgId: toOrgId("synthetic-cleanup-org"), userId: "member" };
const projectId = "synthetic-cleanup-project";
const common = { syntheticOnly: true };
const packId = "work-dataset-cleanup";

async function load(version: string) {
  const url = new URL(`../../../../skills/starter-packs/${packId}/${version}.json`, import.meta.url);
  const pack = verifySkillStarterPack(JSON.parse(await readFile(url, "utf8")), { packId, packVersion: version });
  const [skill] = pack.skills;
  ok(skill);
  const versionId = "synthetic-" + version;
  return {
    versionId, stableName: skill.stableName, content: "", name: skill.name,
    package: { skillId: skill.stableName, versionId, files: skill.files },
  };
}

function upload(id: string, document: unknown, artifactId = id + "-artifact") {
  const bytes = Buffer.from(JSON.stringify(document));
  const metadata = { versionId: id + "-version", artifactId, contentHash: versionContentHash([computeContentHash(bytes)]), sizeBytes: bytes.length };
  return { document, bytes, metadata, ref: { versionId: metadata.versionId, sha256: metadata.contentHash } };
}

function fixture() {
  const sourceRows = [{ rowId: "r1", cells: [{ column: "note", value: "  example  " }, { column: "length", value: "4" }] }];
  const dataset = upload("dataset", { ...common, kind: "dataset", datasetId: "survey-data", rows: sourceRows });
  const ruleset = upload("ruleset", { ...common, kind: "ruleset", rulesetId: "approved-fixture-rules",
    rules: [{ column: "note", operation: "trim-text" },
      { column: "length", operation: "exact-integer-unit-conversion", unit: "meters-to-millimeters" }],
  });
  const files = [dataset, ruleset];
  let allowed = true;
  let current = true;
  const sources = {
    readCurrentBytes: async (org: string, user: string, project: string, ref: { versionId: string; expectedSha256: string }) => {
      if (!allowed || org !== actor.orgId || user !== actor.userId || project !== projectId) throw Error("denied");
      const source = files.find(candidate => candidate.ref.versionId === ref.versionId);
      if (!source || source.ref.sha256 !== ref.expectedSha256 || (!current && source === ruleset)) throw Error("stale");
      return source;
    },
  };
  const request = { compatibility: "S159-project-cleanup-v1", projectId, dataset: dataset.ref, ruleset: ruleset.ref };
  return { sourceRows, files, dataset, ruleset, sources, request, revoke: () => { allowed = false; }, rollover: () => { current = false; } };
}

test("binds two exact sources and creates a separate preview with cell provenance", async () => {
  const [skill, legacy] = await Promise.all([load("0.2.0"), load("0.1.0")]);
  equal(isExactDatasetCleanupSourceCandidate(skill), true);
  equal(isExactDatasetCleanupSourceCandidate(legacy), false);
  const { sourceRows, dataset, ruleset, sources, request } = fixture();
  const prepared = await prepareDatasetCleanupTrial(sources, actor, JSON.stringify(request));
  ok(prepared);
  const result = await executeScript({
    script: datasetCleanupTrialScript(prepared).split("\n").slice(1, -1).join("\n"), timeoutMs: 10_000,
    inputFiles: skill.package.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
  });
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["dataset-cleanup-preview.json"]);
  const bytes = Buffer.from(result.files[0]!.contentBase64, "base64");
  const output = BoundDatasetCleanupOutput.parse(JSON.parse(bytes.toString("utf8")));
  deepStrictEqual(output.sources, {
    projectId, dataset: { ...dataset.ref, artifactId: dataset.metadata.artifactId },
    ruleset: { ...ruleset.ref, artifactId: ruleset.metadata.artifactId },
  });
  deepStrictEqual(output.rows[0]?.cells.map(cell => [cell.original, cell.proposed]), [["  example  ", "example"], ["4", "4000"]]);
  equal(sourceRows[0]?.cells[0]?.value, "  example  ");
  equal(output.dataset.datasetId, "survey-data");
  equal(output.requiresHumanReview, true);
  if (process.env.WORK_STACK_S159_EVIDENCE) {
    await writeFile(process.env.WORK_STACK_S159_EVIDENCE,
      JSON.stringify({ subject: "0.2.0", output, sha256: createHash("sha256").update(bytes).digest("hex") }, null, 2) + "\n");
  }
});

test("rejects wrong project, actor, version, digest, caller rules, rollover and revocation", async () => {
  const { request, sources, rollover } = fixture();
  const prepare = (input: unknown, user = actor) => prepareDatasetCleanupTrial(sources, user, JSON.stringify(input));
  equal(await prepare({ ...request, projectId: "other-project" }), null);
  equal(await prepare(request, { ...actor, userId: "other-member" }), null);
  equal(await prepare({ ...request, rules: [] }), null);
  equal(await prepare({ ...request, dataset: { ...request.dataset, versionId: "old" } }), null);
  equal(await prepare({ ...request, dataset: { ...request.dataset, sha256: "0".repeat(64) } }), null);
  rollover();
  equal(await prepare(request), null);
  const revoked = fixture();
  revoked.revoke();
  equal(await prepareDatasetCleanupTrial(revoked.sources, actor, JSON.stringify(revoked.request)), null);
});

test("rejects aliasing, swapped kinds, malformed source data and tampered bytes", async () => {
  const { files, dataset, ruleset, sources, request } = fixture();
  const prepare = (input: unknown) => prepareDatasetCleanupTrial(sources, actor, JSON.stringify(input));
  equal(await prepare({ ...request, dataset: request.ruleset, ruleset: request.dataset }), null);
  const doc = ruleset.document as object;
  const malformed = upload("malformed", { ...doc, rules: [{ column: "note", operation: "overwrite-source" }] });
  files.push(malformed);
  equal(await prepare({ ...request, ruleset: malformed.ref }), null);
  const alias = upload("same-artifact", doc, dataset.metadata.artifactId);
  files.push(alias);
  equal(await prepare({ ...request, ruleset: alias.ref }), null);
  ruleset.bytes[0] = 32;
  equal(await prepare(request), null);
});

test("worker admits exact S159, rechecks before saving and records the terminal result", async () => {
  const skill = await load("0.2.0");
  for (const staleDuringExecution of [false, true]) {
    const { dataset, ruleset, sources, request, rollover } = fixture();
    const sourceDigests = [dataset, ruleset].map(item => createHash("sha256").update(item.bytes).digest("hex"));
    const successes: Parameters<ExecuteTrialRunDeps["store"]["succeed"]>[0][] = [];
    const failures: Parameters<ExecuteTrialRunDeps["store"]["fail"]>[0][] = [];
    const writes = new Map<string, Uint8Array>();
    const launch = { sandbox: 0, model: 0 };
    const id = staleDuringExecution ? "cleanup-stale" : "cleanup-current";
    const processed = await executeQueuedTrialRuns({
      projectSources: sources,
      store: {
        enqueue: async () => { throw Error("Unexpected enqueue"); },
        claimQueued: async org => org === actor.orgId ? [{ id, actorId: actor.userId, versionId: skill.versionId, sampleInput: JSON.stringify(request) }] : [],
        succeed: async record => { successes.push(record); },
        fail: async record => { failures.push(record); },
        findForActor: async () => null,
      },
      runs: { readPinnedSkills: async (org, ids) => org === actor.orgId && ids[0] === skill.versionId ? [skill] : [] },
      objects: {
        putOnce: async (key, bytes) => { equal(writes.has(key), false); writes.set(key, bytes); },
        get: async key => writes.get(key) ?? null,
        head: async () => null,
      },
      model: { complete: async () => { launch.model++; throw Error("Unexpected model"); } },
      sandbox: { run: async options => {
        launch.sandbox++;
        const outcome = await executeScript(options);
        if (staleDuringExecution) rollover();
        return outcome;
      } },
      modelProvider: "none", modelId: "", log: () => undefined,
    }, { orgId: actor.orgId });
    equal(processed, 1);
    deepStrictEqual(launch, { sandbox: 1, model: 0 });
    deepStrictEqual([dataset, ruleset].map(item => createHash("sha256").update(item.bytes).digest("hex")), sourceDigests);
    if (staleDuringExecution) {
      equal(writes.size, 0);
      equal(successes.length, 0);
      equal(failures[0]?.code, "DEPENDENCY_UNAVAILABLE");
      continue;
    }
    equal(failures.length, 0);
    equal(writes.size, 1);
    const artifact = successes[0]?.artifacts[0];
    equal(artifact?.name, "dataset-cleanup-preview.json");
    const bytes = writes.get(artifact!.objectKey);
    ok(bytes);
    const output = BoundDatasetCleanupOutput.parse(JSON.parse(Buffer.from(bytes).toString()));
    equal(output.sources.dataset.sha256, request.dataset.sha256);
    equal(output.rows[0]?.cells[1]?.proposed, "4000");
  }
});
