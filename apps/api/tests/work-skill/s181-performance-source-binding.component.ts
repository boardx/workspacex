import { deepStrictEqual, equal, ok } from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { test } from "node:test";
import { BoundPerformanceAnalysisOutput } from "@repo/contracts/performance-analysis-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { executeQueuedTrialRuns, type ExecuteTrialRunDeps } from "../../src/application/skill/execute-trial-run";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { toOrgId } from "../../src/domain/org-id";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";
import {
  performanceAnalysisTrialScript, isExactPerformanceAnalysisSourceCandidate, preparePerformanceAnalysisTrial,
} from "../../src/application/skill/prepare-performance-analysis-trial";

const actor = { orgId: toOrgId("synthetic-performance-org"), userId: "member" };
const projectId = "synthetic-performance-project";
const common = { syntheticOnly: true, operation: "catalog-list", workloadRef: "synthetic-workload" };
const packId = "work-performance-analysis";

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

function fixture(baselineWorkload = common.workloadRef) {
  const samples = (offset: number) => Array.from({ length: 20 }, (_, index) => ({ sampleId: "sample-" + index, latencyMs: index + offset }));
  const baseline = upload("baseline", { ...common, kind: "baseline", workloadRef: baselineWorkload, samples: samples(0) },
    "34bdc743-0e1e-484c-9050-a6df536b4418");
  const candidate = upload("candidate", { ...common, kind: "candidate", samples: samples(2) },
    "084139d1-bd89-4592-a43d-5708b47a2e74");
  const budget = upload("budget", { ...common, kind: "budget", budgetP95Ms: 19 });
  const files = [baseline, candidate, budget];
  let canRead = true;
  let current = true;
  const sources = {
    readCurrentBytes: async (org: string, user: string, project: string, ref: { versionId: string; expectedSha256: string }) => {
      if (!canRead || org !== actor.orgId || user !== actor.userId || project !== projectId) throw Error("denied");
      const source = files.find(item => item.ref.versionId === ref.versionId);
      if (!source || source.ref.sha256 !== ref.expectedSha256 || (!current && source === budget)) throw Error("stale");
      return source;
    },
  };
  const request = { compatibility: "S181-project-latency-comparison-v1", projectId, baseline: baseline.ref, candidate: candidate.ref, budget: budget.ref };
  return { files, sources, request, baseline, candidate, budget, revoke: () => { canRead = false; }, rollover: () => { current = false; } };
}

async function execute(skill: Awaited<ReturnType<typeof load>>, prepared: NonNullable<Awaited<ReturnType<typeof preparePerformanceAnalysisTrial>>>) {
  const result = await executeScript({
    script: performanceAnalysisTrialScript(prepared).split("\n").slice(1, -1).join("\n"), timeoutMs: 10_000,
    inputFiles: skill.package.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
  });
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["latency-comparison-draft.json"]);
  const bytes = Buffer.from(result.files[0]!.contentBase64, "base64");
  return { bytes, output: BoundPerformanceAnalysisOutput.parse(JSON.parse(bytes.toString("utf8"))) };
}

test("uses all three exact sources and retains the candidate's source-backed budget result", async () => {
  const [skill, legacy] = await Promise.all([load("0.2.0"), load("0.1.0")]);
  equal(isExactPerformanceAnalysisSourceCandidate(skill), true);
  equal(isExactPerformanceAnalysisSourceCandidate(legacy), false);
  const { baseline, candidate, budget, sources, request } = fixture();
  const prepared = await preparePerformanceAnalysisTrial(sources, actor, JSON.stringify(request));
  ok(prepared);
  const { bytes, output } = await execute(skill, prepared);
  deepStrictEqual(output.sources, { projectId, baseline: { ...baseline.ref, artifactId: baseline.metadata.artifactId },
    candidate: { ...candidate.ref, artifactId: candidate.metadata.artifactId }, budget: { ...budget.ref, artifactId: budget.metadata.artifactId } });
  equal(output.candidate.evidenceRef, candidate.metadata.artifactId);
  equal(output.baseline.p95Ms, 18);
  equal(output.candidate.p95Ms, 20);
  equal(output.p95DeltaMs, 2);
  equal(output.budgetStatus, "over-budget");
  if (process.env.WORK_STACK_S181_EVIDENCE) await writeFile(process.env.WORK_STACK_S181_EVIDENCE,
    JSON.stringify({ subject: "0.2.0", output, sha256: createHash("sha256").update(bytes).digest("hex") }, null, 2) + "\n");
});

test("does not treat authorized evidence from a different workload as a comparison", async () => {
  const skill = await load("0.2.0");
  const { sources, request } = fixture("other-workload");
  const prepared = await preparePerformanceAnalysisTrial(sources, actor, JSON.stringify(request));
  ok(prepared);
  const { output } = await execute(skill, prepared);
  equal(output.p95DeltaMs, null);
  equal(output.budgetStatus, "over-budget");
  deepStrictEqual(output.blockers, ["workload-mismatch"]);
});

test("rejects wrong project, actor, source digest or caller data, rollover and revocation", async () => {
  const { request, sources, rollover } = fixture();
  const prepare = (input: unknown, by = actor) => preparePerformanceAnalysisTrial(sources, by, JSON.stringify(input));
  equal(await prepare({ ...request, projectId: "other" }), null);
  equal(await prepare(request, { ...actor, userId: "other-member" }), null);
  equal(await prepare({ ...request, budgetP95Ms: 1 }), null);
  equal(await prepare({ ...request, budget: { ...request.budget, sha256: "0".repeat(64) } }), null);
  rollover();
  equal(await prepare(request), null);
  const second = fixture();
  second.revoke();
  equal(await preparePerformanceAnalysisTrial(second.sources, actor, JSON.stringify(second.request)), null);
});

test("requires three distinct artifact sources with matching budget operation/workload, and verifies actual bytes", async () => {
  const { files, sources, request, candidate, budget } = fixture();
  const prepare = (input: unknown) => preparePerformanceAnalysisTrial(sources, actor, JSON.stringify(input));
  equal(await prepare({ ...request, baseline: request.candidate, candidate: request.baseline }), null);
  const doc = budget.document as object;
  for (const patch of [{ operation: "other-operation" }, { workloadRef: "wrong-workload" }]) {
    const mismatched = upload("incompatible", { ...doc, ...patch });
    files.push(mismatched);
    equal(await prepare({ ...request, budget: mismatched.ref }), null);
    files.pop();
  }
  const alias = upload("same-artifact", doc, candidate.metadata.artifactId);
  files.push(alias);
  equal(await prepare({ ...request, budget: alias.ref }), null);
  budget.bytes[0] = 32;
  equal(await prepare(request), null);
});

test("exact registered S181 writes only after revalidation, with stale execution terminal", async () => {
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
      equal(artifact?.name, "latency-comparison-draft.json");
      const bytes = stored.get(artifact!.objectKey);
      ok(bytes);
      const output = BoundPerformanceAnalysisOutput.parse(JSON.parse(Buffer.from(bytes).toString("utf8")));
      equal(output.p95DeltaMs, 2);
      equal(output.budgetStatus, "over-budget");
      equal(output.requiresHumanReview, true);
      equal(output.sources.budget.sha256, request.budget.sha256);
    }
  }
});
