import { deepStrictEqual, equal, ok } from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { test } from "node:test";
import { BoundDeployChecklistOutput } from "@repo/contracts/deploy-checklist-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { executeQueuedTrialRuns, type ExecuteTrialRunDeps } from "../../src/application/skill/execute-trial-run";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { toOrgId } from "../../src/domain/org-id";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";
import {
  deployChecklistTrialScript, isExactDeployChecklistSourceCandidate, prepareDeployChecklistTrial,
} from "../../src/application/skill/prepare-deploy-checklist-trial";

const actor = { orgId: toOrgId("synthetic-release-org"), userId: "member" };
const projectId = "synthetic-release-project";
const common = { syntheticOnly: true, releaseId: "catalog-release" };
const packId = "work-deploy-checklist";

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
  const releaseSha256 = "a".repeat(64);
  const revision = upload("release", { ...common, kind: "release", releaseSha256 });
  const exact = upload("exact", { ...common, kind: "evidence", item: "artifact-provenance", releaseSha256, state: "documented" });
  const stale = upload("stale", { ...common, kind: "evidence", item: "recovery-plan", releaseSha256: "b".repeat(64), state: "documented" });
  const files = [revision, exact, stale];
  let canRead = true;
  let current = true;
  const sources = {
    readCurrentBytes: async (org: string, user: string, project: string, ref: { versionId: string; expectedSha256: string }) => {
      if (!canRead || org !== actor.orgId || user !== actor.userId || project !== projectId) throw Error("denied");
      const source = files.find(item => item.ref.versionId === ref.versionId);
      if (!source || source.ref.sha256 !== ref.expectedSha256 || (!current && source === exact)) throw Error("stale");
      return source;
    },
  };
  const request = { compatibility: "S178-project-release-evidence-v1", projectId, release: revision.ref, materials: [exact.ref, stale.ref] };
  return { files, sources, request, revision, exact, stale, revoke: () => { canRead = false; }, rollover: () => { current = false; } };
}

test("binds authorized exact synthetic sources but never promotes a stale documented evidence", async () => {
  const [skill, legacy] = await Promise.all([load("0.2.0"), load("0.1.0")]);
  equal(isExactDeployChecklistSourceCandidate(skill), true);
  equal(isExactDeployChecklistSourceCandidate(legacy), false);
  const { revision, exact, stale, sources, request } = fixture();
  const prepared = await prepareDeployChecklistTrial(sources, actor, JSON.stringify(request));
  ok(prepared);
  const result = await executeScript({
    script: deployChecklistTrialScript(prepared).split("\n").slice(1, -1).join("\n"), timeoutMs: 10_000,
    inputFiles: skill.package.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
  });
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["release-evidence-draft.json"]);
  const bytes = Buffer.from(result.files[0]!.contentBase64, "base64");
  const output = BoundDeployChecklistOutput.parse(JSON.parse(bytes.toString("utf8")));
  deepStrictEqual(output.sources, { projectId, release: { ...revision.ref, artifactId: revision.metadata.artifactId },
    materials: [exact, stale].map(item => ({ ...item.ref, artifactId: item.metadata.artifactId })) });
  deepStrictEqual(output.checklist.map(row => row.status), ["documented", "missing", "missing", "stale-release", "missing"]);
  equal(output.checklist[0]?.evidence?.evidenceSha256, exact.ref.sha256);
  equal(output.checklist[3]?.evidence?.state, "documented");
  equal(output.reviewState, "needs-resolution");
  equal(output.humanDecisionRequired, true);
  if (process.env.WORK_STACK_S178_EVIDENCE) await writeFile(process.env.WORK_STACK_S178_EVIDENCE,
    JSON.stringify({ subject: "0.2.0", output, sha256: createHash("sha256").update(bytes).digest("hex") }, null, 2) + "\n");
});

test("rejects wrong project, actor, hash, inline fields, rollover and revocation", async () => {
  const { sources, request, rollover } = fixture();
  const prepare = (input: unknown, by = actor) => prepareDeployChecklistTrial(sources, by, JSON.stringify(input));
  equal(await prepare({ ...request, projectId: "other" }), null);
  equal(await prepare(request, { ...actor, userId: "other-member" }), null);
  equal(await prepare({ ...request, approved: true }), null);
  equal(await prepare({ ...request, release: { ...request.release, sha256: "0".repeat(64) } }), null);
  rollover();
  equal(await prepare(request), null);
  const second = fixture();
  second.revoke();
  equal(await prepareDeployChecklistTrial(second.sources, actor, JSON.stringify(second.request)), null);
});

test("requires correct source kind, distinct artifact and matching release ID and checks actual bytes", async () => {
  const { files, sources, request, revision, exact } = fixture();
  const prepare = (input: unknown) => prepareDeployChecklistTrial(sources, actor, JSON.stringify(input));
  equal(await prepare({ ...request, release: exact.ref }), null);
  equal(await prepare({ ...request, materials: [request.materials[0], request.materials[0]] }), null);
  const doc = exact.document as object;
  const foreign = upload("foreign", { ...doc, releaseId: "other-release" });
  files.push(foreign);
  equal(await prepare({ ...request, materials: [foreign.ref] }), null);
  const alias = upload("same-artifact", doc, revision.metadata.artifactId);
  files.push(alias);
  equal(await prepare({ ...request, materials: [alias.ref] }), null);
  exact.bytes[0] = 32;
  equal(await prepare(request), null);
});

test("exact registered S178 writes only after revalidation, with stale execution terminal", async () => {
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
      equal(artifact?.name, "release-evidence-draft.json");
      const bytes = stored.get(artifact!.objectKey);
      ok(bytes);
      const output = BoundDeployChecklistOutput.parse(JSON.parse(Buffer.from(bytes).toString("utf8")));
      deepStrictEqual(output.checklist.map(check => check.status), ["documented", "missing", "missing", "stale-release", "missing"]);
      equal(output.reviewState, "needs-resolution");
      equal(output.humanDecisionRequired, true);
      equal(output.sources.release.sha256, request.release.sha256);
    }
  }
});
