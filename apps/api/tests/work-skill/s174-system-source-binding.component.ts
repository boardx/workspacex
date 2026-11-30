import { deepStrictEqual, equal, ok } from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { test } from "node:test";
import { BoundSystemDesignOutput } from "@repo/contracts/system-design-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { executeQueuedTrialRuns, type ExecuteTrialRunDeps } from "../../src/application/skill/execute-trial-run";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { toOrgId } from "../../src/domain/org-id";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";
import {
  systemDesignTrialScript, isExactSystemDesignSourceCandidate, prepareSystemDesignTrial,
} from "../../src/application/skill/prepare-system-design-trial";

const actor = { orgId: toOrgId("synthetic-system-org"), userId: "member" };
const projectId = "synthetic-system-project";
const packId = "work-system-design";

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
    syntheticOnly: true, intent: "Review synthetic catalog interfaces",
    requirements: [{ requirementId: "R1", statement: "Show current catalog items", evidenceRef: "page-request" }],
    interfaces: [{ interfaceId: "I1", consumer: "catalog-view", provider: "catalog-service", contractRef: "query-contract", effect: "read" }],
    mappings: [{ requirementId: "R1", interfaceId: "I1", rationaleRef: "catalog-grounding" }],
  };
  const file = upload("spec", data);
  const invalid = upload("invalid", { ...data, interfaces: [{ interfaceId: "wrong id", effect: "execute" }] });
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
  const request = { compatibility: "S174-project-system-design-v1", projectId, source: file.ref };
  return { data, file, invalid, sources, request, revoke: () => { allowed = false; }, rollover: () => { current = false; } };
}

test("uses the exact current source and preserves interface traceability in the draft", async () => {
  const [skill, legacy] = await Promise.all([load("0.2.0"), load("0.1.0")]);
  equal(isExactSystemDesignSourceCandidate(skill), true);
  equal(isExactSystemDesignSourceCandidate(legacy), false);
  const { data, file, sources, request } = fixture();
  const prepared = await prepareSystemDesignTrial(sources, actor, JSON.stringify(request));
  ok(prepared);
  const result = await executeScript({
    script: systemDesignTrialScript(prepared).split("\n").slice(1, -1).join("\n"), timeoutMs: 10_000,
    inputFiles: skill.package.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
  });
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["system-design-draft.json"]);
  const bytes = Buffer.from(result.files[0]!.contentBase64, "base64");
  const output = BoundSystemDesignOutput.parse(JSON.parse(bytes.toString("utf8")));
  deepStrictEqual(output.source, { ...file.ref, projectId, artifactId: file.metadata.artifactId });
  deepStrictEqual(output.requirements, [{ ...data.requirements[0], interfaceIds: ["I1"], blockers: [] }]);
  deepStrictEqual(output.interfaces, [{ ...data.interfaces[0], requirementIds: ["R1"], blockers: [] }]);
  deepStrictEqual(output.mappings, [{ ...data.mappings[0], status: "documented" }]);
  equal(output.validation, "ready-for-review");
  equal(output.requiresHumanReview, true);
  if (process.env.WORK_STACK_S174_EVIDENCE) {
    await writeFile(process.env.WORK_STACK_S174_EVIDENCE,
      JSON.stringify({ subject: "0.2.0", output, sha256: createHash("sha256").update(bytes).digest("hex") }, null, 2) + "\n");
  }
});

test("rejects wrong project, actor, version or digest and caller-provided mappings", async () => {
  const { sources, request } = fixture();
  const prepare = (input: unknown, user = actor) => prepareSystemDesignTrial(sources, user, JSON.stringify(input));
  equal(await prepare({ ...request, projectId: "other-project" }), null);
  equal(await prepare(request, { ...actor, userId: "other-member" }), null);
  equal(await prepare({ ...request, source: { ...request.source, versionId: "other-version" } }), null);
  equal(await prepare({ ...request, source: { ...request.source, sha256: "0".repeat(64) } }), null);
  equal(await prepare({ ...request, mappings: [] }), null);
});

test("rejects unreadable, stale, invalid-schema and tampered stored bytes", async () => {
  const stale = fixture();
  stale.rollover();
  equal(await prepareSystemDesignTrial(stale.sources, actor, JSON.stringify(stale.request)), null);
  const denied = fixture();
  denied.revoke();
  equal(await prepareSystemDesignTrial(denied.sources, actor, JSON.stringify(denied.request)), null);
  const corrupt = fixture();
  equal(await prepareSystemDesignTrial(corrupt.sources, actor, JSON.stringify({ ...corrupt.request, source: corrupt.invalid.ref })), null);
  corrupt.file.bytes[0] = 32;
  equal(await prepareSystemDesignTrial(corrupt.sources, actor, JSON.stringify(corrupt.request)), null);
});

test("exact registered S174 writes only after revalidation, with stale execution terminal", async () => {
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
      equal(artifact?.name, "system-design-draft.json");
      const bytes = stored.get(artifact!.objectKey);
      ok(bytes);
      const output = BoundSystemDesignOutput.parse(JSON.parse(Buffer.from(bytes).toString("utf8")));
      deepStrictEqual(output.requirements[0]?.interfaceIds, ["I1"]);
      deepStrictEqual(output.interfaces[0]?.requirementIds, ["R1"]);
      equal(output.requiresHumanReview, true);
      equal(output.source.sha256, request.source.sha256);
    }
  }
});
