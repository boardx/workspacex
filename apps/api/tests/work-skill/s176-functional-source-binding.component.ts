import { deepStrictEqual, equal, ok } from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { test } from "node:test";
import { BoundFunctionalTriageOutput } from "@repo/contracts/functional-triage-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { executeQueuedTrialRuns, type ExecuteTrialRunDeps } from "../../src/application/skill/execute-trial-run";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { toOrgId } from "../../src/domain/org-id";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";
import {
  functionalTriageTrialScript, isExactFunctionalTriageSourceCandidate, prepareFunctionalTriageTrial,
} from "../../src/application/skill/prepare-functional-triage-trial";

const actor = { orgId: toOrgId("synthetic-triage-org"), userId: "member" };
const projectId = "synthetic-triage-project";
const common = { syntheticOnly: true, caseSetId: "catalog-functional" };
const packId = "work-functional-triage";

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
  const baseline = upload("baseline", { ...common, kind: "baseline", rows: [
    { checkId: "sort", area: "ordering", observed: "matches-expectation", evidenceRef: "baseline-sort" },
    { checkId: "label", area: "display", observed: "differs-from-expectation", evidenceRef: "baseline-label" },
  ] });
  const candidate = upload("candidate", { ...common, kind: "candidate", rows: [
    { checkId: "sort", area: "ordering", observed: "differs-from-expectation", evidenceRef: "candidate-sort" },
  ] });
  const files = [baseline, candidate];
  let allowed = true;
  let current = true;
  const sources = {
    readCurrentBytes: async (org: string, user: string, project: string, ref: { versionId: string; expectedSha256: string }) => {
      if (!allowed || org !== actor.orgId || user !== actor.userId || project !== projectId) throw Error("denied");
      const source = files.find(candidate => candidate.ref.versionId === ref.versionId);
      if (!source || source.ref.sha256 !== ref.expectedSha256 || (!current && source === candidate)) throw Error("stale");
      return source;
    },
  };
  const request = { compatibility: "S176-project-functional-observations-v1", projectId, baseline: baseline.ref, candidate: candidate.ref };
  return { files, baseline, candidate, sources, request, revoke: () => { allowed = false; }, rollover: () => { current = false; } };
}

test("binds both exact files, aligns observations by check and retains unknown gaps", async () => {
  const [skill, legacy] = await Promise.all([load("0.2.0"), load("0.1.0")]);
  equal(isExactFunctionalTriageSourceCandidate(skill), true);
  equal(isExactFunctionalTriageSourceCandidate(legacy), false);
  const { baseline, candidate, sources, request } = fixture();
  const prepared = await prepareFunctionalTriageTrial(sources, actor, JSON.stringify(request));
  ok(prepared);
  const result = await executeScript({
    script: functionalTriageTrialScript(prepared).split("\n").slice(1, -1).join("\n"), timeoutMs: 10_000,
    inputFiles: skill.package.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
  });
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["functional-triage-draft.json"]);
  const bytes = Buffer.from(result.files[0]!.contentBase64, "base64");
  const output = BoundFunctionalTriageOutput.parse(JSON.parse(bytes.toString("utf8")));
  deepStrictEqual(output.sources, { projectId, caseSetId: common.caseSetId,
    baseline: { ...baseline.ref, artifactId: baseline.metadata.artifactId },
    candidate: { ...candidate.ref, artifactId: candidate.metadata.artifactId } });
  deepStrictEqual(output.observations.map(row => [row.checkId, row.disposition, row.gaps]), [
    ["sort", "candidate-only-difference", []], ["label", "evidence-missing", ["candidate"]],
  ]);
  equal(output.observations[1]?.candidate, "unknown");
  equal(output.cause, "not-determined");
  if (process.env.WORK_STACK_S176_EVIDENCE) await writeFile(process.env.WORK_STACK_S176_EVIDENCE,
    JSON.stringify({ subject: "0.2.0", output, sha256: createHash("sha256").update(bytes).digest("hex") }, null, 2) + "\n");
});

test("rejects wrong project, actor, digest, caller records, rollover and revocation", async () => {
  const { request, sources, rollover } = fixture();
  const prepare = (input: unknown, user = actor) => prepareFunctionalTriageTrial(sources, user, JSON.stringify(input));
  equal(await prepare({ ...request, projectId: "other-project" }), null);
  equal(await prepare(request, { ...actor, userId: "other-member" }), null);
  equal(await prepare({ ...request, observations: [] }), null);
  equal(await prepare({ ...request, candidate: { ...request.candidate, sha256: "0".repeat(64) } }), null);
  rollover();
  equal(await prepare(request), null);
  const revoked = fixture();
  revoked.revoke();
  equal(await prepareFunctionalTriageTrial(revoked.sources, actor, JSON.stringify(revoked.request)), null);
});

test("rejects aliasing, swapped source kinds, mismatched case set or check area, and tampered bytes", async () => {
  const { files, baseline, candidate, sources, request } = fixture();
  const prepare = (input: unknown) => prepareFunctionalTriageTrial(sources, actor, JSON.stringify(input));
  equal(await prepare({ ...request, baseline: request.candidate, candidate: request.baseline }), null);
  const doc = candidate.document as { rows: object[] };
  for (const patch of [
    { caseSetId: "another-suite" },
    { rows: [{ ...doc.rows[0], area: "display" }] },
    { rows: [doc.rows[0], doc.rows[0]] },
  ]) {
    const wrong = upload("mismatch", { ...doc, ...patch });
    files.push(wrong);
    equal(await prepare({ ...request, candidate: wrong.ref }), null);
    files.pop();
  }
  const alias = upload("same-artifact", doc, baseline.metadata.artifactId);
  files.push(alias);
  equal(await prepare({ ...request, candidate: alias.ref }), null);
  candidate.bytes[0] = 32;
  equal(await prepare(request), null);
});

test("exact registered S176 writes only after revalidation, with stale execution terminal", async () => {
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
      equal(artifact?.name, "functional-triage-draft.json");
      const bytes = stored.get(artifact!.objectKey);
      ok(bytes);
      const output = BoundFunctionalTriageOutput.parse(JSON.parse(Buffer.from(bytes).toString("utf8")));
      deepStrictEqual(output.observations.map(check => check.disposition), ["candidate-only-difference", "evidence-missing"]);
      equal(output.validation, "needs-evidence");
      equal(output.requiresHumanReview, true);
      equal(output.cause, "not-determined");
      equal(output.sources.candidate.sha256, request.candidate.sha256);
    }
  }
});
