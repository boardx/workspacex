import { deepStrictEqual, equal, ok } from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { test } from "node:test";
import { BoundArchitectureDesignOutput } from "@repo/contracts/architecture-design-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { executeQueuedTrialRuns, type ExecuteTrialRunDeps } from "../../src/application/skill/execute-trial-run";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { toOrgId } from "../../src/domain/org-id";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";
import {
  architectureDesignTrialScript, isExactArchitectureDesignSourceCandidate, prepareArchitectureDesignTrial,
} from "../../src/application/skill/prepare-architecture-design-trial";

const actor = { orgId: toOrgId("synthetic-architecture-org"), userId: "member" };
const projectId = "synthetic-architecture-project";
const packId = "work-architecture-design";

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
  const data = {
    syntheticOnly: true, intent: "Review synthetic catalog prerequisites",
    components: [
      { id: "catalog", responsibility: "application", evidenceRef: "catalog-diagram" },
      { id: "store", responsibility: "storage", evidenceRef: "store-diagram" },
    ],
    dependencies: [{ dependent: "catalog", prerequisite: "store", evidenceRef: "dependency-diagram" }],
  };
  const file = upload("graph", data);
  const invalid = upload("invalid", { ...data, components: [{ id: "wrong id", responsibility: "unknown" }] });
  let allowed = true;
  let current = true;
  const sources = {
    readCurrentBytes: async (org: string, user: string, project: string, ref: { versionId: string; expectedSha256: string }) => {
      if (!allowed || !current || org !== actor.orgId || user !== actor.userId || project !== projectId) throw Error("denied");
      const source = [file, invalid].find(candidate => candidate.ref.versionId === ref.versionId);
      if (!source || source.ref.sha256 !== ref.expectedSha256) throw Error("stale");
      return source;
    },
  };
  const request = { compatibility: "S173-project-architecture-v1", projectId, source: file.ref };
  return { data, file, invalid, sources, request, revoke: () => { allowed = false; }, rollover: () => { current = false; } };
}

test("uses the exact current source and preserves dependency layers in the draft", async () => {
  const [skill, legacy] = await Promise.all([load("0.2.0"), load("0.1.0")]);
  equal(isExactArchitectureDesignSourceCandidate(skill), true);
  equal(isExactArchitectureDesignSourceCandidate(legacy), false);
  const { data, file, sources, request } = fixture();
  const prepared = await prepareArchitectureDesignTrial(sources, actor, JSON.stringify(request));
  ok(prepared);
  const result = await executeScript({
    script: architectureDesignTrialScript(prepared).split("\n").slice(1, -1).join("\n"), timeoutMs: 10_000,
    inputFiles: skill.package.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
  });
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["architecture-design-draft.json"]);
  const bytes = Buffer.from(result.files[0]!.contentBase64, "base64");
  const output = BoundArchitectureDesignOutput.parse(JSON.parse(bytes.toString("utf8")));
  deepStrictEqual(output.source, { ...file.ref, projectId, artifactId: file.metadata.artifactId });
  deepStrictEqual(output.components, data.components);
  deepStrictEqual(output.dependencies, data.dependencies);
  deepStrictEqual(output.prerequisiteLayers, [["store"], ["catalog"]]);
  equal(output.validation, "ready-for-review");
  equal(output.requiresHumanReview, true);
  if (process.env.WORK_STACK_S173_EVIDENCE) {
    await writeFile(process.env.WORK_STACK_S173_EVIDENCE,
      JSON.stringify({ subject: "0.2.0", output, sha256: createHash("sha256").update(bytes).digest("hex") }, null, 2) + "\n");
  }
});

test("rejects wrong project, actor, version or digest and caller-provided dependencies", async () => {
  const { sources, request } = fixture();
  const prepare = (input: unknown, user = actor) => prepareArchitectureDesignTrial(sources, user, JSON.stringify(input));
  equal(await prepare({ ...request, projectId: "other-project" }), null);
  equal(await prepare(request, { ...actor, userId: "other-member" }), null);
  equal(await prepare({ ...request, source: { ...request.source, versionId: "other-version" } }), null);
  equal(await prepare({ ...request, source: { ...request.source, sha256: "0".repeat(64) } }), null);
  equal(await prepare({ ...request, dependencies: [] }), null);
});

test("rejects unreadable, stale, invalid-schema and tampered stored bytes", async () => {
  const stale = fixture();
  stale.rollover();
  equal(await prepareArchitectureDesignTrial(stale.sources, actor, JSON.stringify(stale.request)), null);
  const denied = fixture();
  denied.revoke();
  equal(await prepareArchitectureDesignTrial(denied.sources, actor, JSON.stringify(denied.request)), null);
  const corrupt = fixture();
  equal(await prepareArchitectureDesignTrial(corrupt.sources, actor, JSON.stringify({ ...corrupt.request, source: corrupt.invalid.ref })), null);
  corrupt.file.bytes[0] = 32;
  equal(await prepareArchitectureDesignTrial(corrupt.sources, actor, JSON.stringify(corrupt.request)), null);
});


test("exact registered S173 writes only after revalidation, with stale execution terminal", async () => {
  for (const stale of [false, true]) {
    const { sources: projectSources, request, rollover } = fixture();
    const skill = await load("0.2.0");
    const previous: ExecuteTrialRunDeps["store"]["findForActor"] = async () => null;
    const stored = new Map<string, Uint8Array>();
    const finished: Parameters<ExecuteTrialRunDeps["store"]["succeed"]>[0][] = [];
    const failed: Parameters<ExecuteTrialRunDeps["store"]["fail"]>[0][] = [];
    const invoke = { sandbox: 0, model: 0 };
    const id = stale ? "run-stale" : "run-current";
    equal(await executeQueuedTrialRuns({
      projectSources,
      store: {
        enqueue: async () => { throw Error("unused"); },
        claimQueued: async org => org === actor.orgId ? [{ id, actorId: actor.userId, versionId: skill.versionId, sampleInput: JSON.stringify(request) }] : [],
        succeed: async value => { finished.push(value); },
        fail: async value => { failed.push(value); },
        findForActor: previous,
      },
      runs: { readPinnedSkills: async (org, ids) => org === actor.orgId && ids[0] === skill.versionId ? [skill] : [] },
      objects: {
        putOnce: async (key, bytes) => { equal(stored.has(key), false); stored.set(key, bytes); },
        get: async key => stored.get(key) ?? null,
        head: async () => null,
      },
      model: { complete: async () => { invoke.model++; throw Error("Unexpected model"); } },
      sandbox: { run: async options => {
        invoke.sandbox++;
        const result = await executeScript(options);
        if (stale) rollover();
        return result;
      } },
      modelProvider: "none", modelId: "", log: () => undefined,
    }, { orgId: actor.orgId }), 1);
    deepStrictEqual(invoke, { sandbox: 1, model: 0 });
    if (stale) {
      equal(finished.length, 0);
      equal(stored.size, 0);
      equal(failed[0]?.code, "DEPENDENCY_UNAVAILABLE");
    } else {
      equal(failed.length, 0);
      equal(stored.size, 1);
      const artifact = finished[0]?.artifacts[0];
      equal(artifact?.name, "architecture-design-draft.json");
      const bytes = stored.get(artifact!.objectKey);
      ok(bytes);
      const output = BoundArchitectureDesignOutput.parse(JSON.parse(Buffer.from(bytes).toString("utf8")));
      deepStrictEqual(output.prerequisiteLayers, [["store"], ["catalog"]]);
      equal(output.source.sha256, request.source.sha256);
    }
  }
});
