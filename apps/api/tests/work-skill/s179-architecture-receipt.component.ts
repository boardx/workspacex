import { deepStrictEqual, equal, match, ok } from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { test } from "node:test";
import { BoundTechnicalDocumentationOutput } from "@repo/contracts/technical-documentation-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { executeQueuedTrialRuns, type ExecuteTrialRunDeps } from "../../src/application/skill/execute-trial-run";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { toOrgId } from "../../src/domain/org-id";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";
import { architectureDesignTrialScript, prepareArchitectureDesignTrial } from "../../src/application/skill/prepare-architecture-design-trial";
import {
  isExactTechnicalDocumentationSourceCandidate, prepareTechnicalDocumentationTrial, technicalDocumentationTrialScript,
} from "../../src/application/skill/prepare-technical-documentation-trial";
import type { TrialRunRow } from "../../src/application/skill/trial-run-async-ports";

const orgId = toOrgId("synthetic-org");
const userId = "synthetic-member";
const actor = { orgId, userId };
const projectId = "synthetic-techdoc";
const draftName = "architecture-design-draft.json";
const trialRunId = "synthetic-architecture-trial";
const objectKey = `skill-trial-runs/${trialRunId}/${draftName}`;
const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

async function load(packId: string, packVersion: string, versionId: string) {
  const path = new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url);
  const pack = verifySkillStarterPack(JSON.parse(await readFile(path, "utf8")), { packId, packVersion });
  const [skill] = pack.skills;
  ok(skill);
  const markdown = skill.files.find(file => file.path === "SKILL.md");
  ok(markdown);
  return {
    versionId, stableName: skill.stableName, name: skill.name, content: Buffer.from(markdown.contentBase64, "base64").toString(),
    package: { skillId: skill.stableName, versionId, files: skill.files },
  };
}

const [architecture, techDoc, legacy] = await Promise.all([
  load("work-architecture-design", "0.2.0", "pinned-s173-0.2.0"),
  load("work-technical-documentation", "0.2.0", "pinned-s179-0.2.0"),
  load("work-technical-documentation", "0.1.0", "pinned-s179-legacy"),
]);
async function execute(skill: typeof techDoc, text: string) {
  const script = text.split("\n").slice(1, -1).join("\n");
  const run = await executeScript({
    script, timeoutMs: 10_000,
    inputFiles: skill.package.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
  });
  equal(run.exitCode, 0, run.stderr);
  equal(run.files.length, 1);
  return { name: run.files[0]!.name, bytes: Buffer.from(run.files[0]!.contentBase64, "base64") };
}

async function fixture() {
  const data = {
    syntheticOnly: true, intent: "Review the synthetic catalog",
    components: [
      { id: "catalog", responsibility: "application", evidenceRef: "catalog-note" },
      { id: "store", responsibility: "storage", evidenceRef: "store-note" },
      { id: "adapter", responsibility: "integration", evidenceRef: null },
    ],
    dependencies: [
      { dependent: "catalog", prerequisite: "store", evidenceRef: "design-note" },
      { dependent: "catalog", prerequisite: "adapter", evidenceRef: "candidate-note" },
    ],
  };
  const sourceBytes = Buffer.from(JSON.stringify(data));
  const metadata = { versionId: "graph-v1", artifactId: "graph-file",
    contentHash: versionContentHash([computeContentHash(sourceBytes)]), sizeBytes: sourceBytes.length };
  const source = { versionId: metadata.versionId, sha256: metadata.contentHash };
  const sampleInput = JSON.stringify({ compatibility: "S173-project-architecture-v1", projectId, source });
  let canRead = true;
  let current = true;
  const deps: Parameters<typeof prepareTechnicalDocumentationTrial>[0] = {
    sources: { readCurrentBytes: async (org, user, project, ref) => {
      if (!canRead || !current || org !== orgId || user !== userId || project !== projectId ||
          ref.versionId !== source.versionId || ref.expectedSha256 !== source.sha256) throw Error("denied");
      return { bytes: sourceBytes, metadata };
    } },
    store: { findForActor: async query => query.id === trialRunId && query.orgId === orgId && query.actorId === userId ? trial() : null },
    runs: { readPinnedSkills: async (org, ids) => org === orgId && ids[0] === architecture.versionId ? [architecture] : [] },
    objects: { get: async key => key === objectKey ? stored : null },
  };
  const architectureInput = await prepareArchitectureDesignTrial(deps.sources, actor, sampleInput);
  ok(architectureInput);
  const original = await execute(architecture, architectureDesignTrialScript(architectureInput));
  equal(original.name, draftName);
  let stored = original.bytes;
  const trial = (): TrialRunRow => ({
    id: trialRunId, actorId: userId, versionId: architecture.versionId, sampleInput, status: "succeeded",
    output: null, durationMs: 1, tokens: 0, failureCode: null, failureStderr: null, attempts: 1,
    artifacts: [{ name: draftName, mime: "application/json", objectKey, sizeBytes: stored.length }],
  });
  const request = () => ({
    compatibility: "S179-current-architecture-draft-v1", projectId, locale: "en-US",
    metadata: { owner: "catalog-team", appliesTo: "1.2.3", reviewBy: "on-contract-change" },
    architecture: { trialRunId, versionId: architecture.versionId, sha256: sha(stored) },
  });
  return { deps, request, graph: { ...source, artifactId: metadata.artifactId }, rollover: () => { current = false; },
    revoke: () => { canRead = false; },
    corrupt: () => { stored[0] = 32; },
    falsify: () => {
      const draft = JSON.parse(stored.toString("utf8"));
      draft.dependencies[0].evidenceRef = "invented";
      stored = Buffer.from(JSON.stringify(draft));
    } };
}

test("uses the current exact S173 draft as a design statement, leaving unsupported dependencies unverified", async () => {
  equal(isExactTechnicalDocumentationSourceCandidate(techDoc), true);
  equal(isExactTechnicalDocumentationSourceCandidate(legacy), false);
  const { deps, request, graph } = await fixture();
  const prepared = await prepareTechnicalDocumentationTrial(deps, actor, JSON.stringify(request()));
  ok(prepared);
  const result = await execute(techDoc, technicalDocumentationTrialScript(prepared));
  const output = BoundTechnicalDocumentationOutput.parse(JSON.parse(result.bytes.toString("utf8")));
  deepStrictEqual(output.provenance, { projectId, graph, architecture: request().architecture });
  equal(output.status, "draft");
  deepStrictEqual(output.sections[0]?.claims.map(claim => [claim.counterpart, claim.claimState]), [
    ["store", "evidenced"], ["adapter", "unverified"],
  ]);
  match(output.sections[0]?.content ?? "", /The design draft records/);
  match(output.sections[0]?.content ?? "", /\[Unverified\]/);
  equal(output.metadata.lastVerifiedAt, null);
  equal(output.metadata.verifiedBy, null);
  equal(output.requiresHumanReview, true);
  if (process.env.WORK_STACK_S179_EVIDENCE) await writeFile(process.env.WORK_STACK_S179_EVIDENCE,
    JSON.stringify({ subject: "0.2.0", output, sha256: sha(result.bytes) }, null, 2) + "\n");
});

test("rejects wrong actor/project/pin/hash and caller claims, and guards against altered receipt contents", async () => {
  const { deps, request, falsify } = await fixture();
  const raw = request();
  const prepare = (value: unknown, by = actor) => prepareTechnicalDocumentationTrial(deps, by, JSON.stringify(value));
  equal(await prepare(raw, { ...actor, userId: "other-member" }), null);
  equal(await prepare({ ...raw, projectId: "foreign-project" }), null);
  equal(await prepare({ ...raw, architecture: { ...raw.architecture, versionId: "bad-pin" } }), null);
  equal(await prepare({ ...raw, architecture: { ...raw.architecture, sha256: "0".repeat(64) } }), null);
  equal(await prepare({ ...raw, facts: [] }), null);
  falsify();
  equal(await prepare(request()), null);
});

test("rejects stale and revoked original graph sources and unreadable stored bytes", async () => {
  for (const invalidate of ["rollover", "revoke", "corrupt"] as const) {
    const item = await fixture();
    item[invalidate]();
    equal(await prepareTechnicalDocumentationTrial(item.deps, actor, JSON.stringify(item.request())), null);
  }
});

test("exact registered S179 writes only after revalidation, with stale execution terminal", async () => {
  for (const stale of [false, true]) {
    const { deps, request: currentRequest, rollover } = await fixture();
    const request = currentRequest();
    const skill = techDoc;
    const projectSources = deps.sources;
    const previous = deps.store.findForActor;
    const stored = new Map<string, Uint8Array>();
    const finished: Parameters<ExecuteTrialRunDeps["store"]["succeed"]>[0][] = [];
    const failed: Parameters<ExecuteTrialRunDeps["store"]["fail"]>[0][] = [];
    const invoke = { sandbox: 0, model: 0 };
    const id = stale ? "run-stale" : "run-current";
    equal(await executeQueuedTrialRuns({
      projectSources,
      store: {
        enqueue: async () => { throw Error("unused"); },
        claimQueued: async org => org === orgId ? [{ id, actorId: actor.userId, versionId: skill.versionId, sampleInput: JSON.stringify(request) }] : [],
        succeed: async value => { finished.push(value); },
        fail: async value => { failed.push(value); },
        findForActor: previous,
      },
      runs: { readPinnedSkills: async (org, ids) => org === orgId && ids[0] === skill.versionId ? [skill] : [architecture].filter(pin => org === orgId && ids.includes(pin.versionId)) },
      objects: {
        putOnce: async (key, bytes) => { equal(stored.has(key), false); stored.set(key, bytes); },
        get: async key => stored.get(key) ?? await deps.objects.get(key),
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
    }, { orgId }), 1);
    deepStrictEqual(invoke, { sandbox: 1, model: 0 });
    if (stale) {
      equal(finished.length, 0);
      equal(stored.size, 0);
      equal(failed[0]?.code, "DEPENDENCY_UNAVAILABLE");
    } else {
      equal(failed.length, 0);
      equal(stored.size, 1);
      const artifact = finished[0]?.artifacts[0];
      equal(artifact?.name, "technical-documentation-draft.json");
      const bytes = stored.get(artifact!.objectKey);
      ok(bytes);
      const output = BoundTechnicalDocumentationOutput.parse(JSON.parse(Buffer.from(bytes).toString("utf8")));
      equal(output.status, "draft");
      deepStrictEqual(output.provenance.architecture, request.architecture);
      equal(output.sections[0]?.claims[1]?.claimState, "unverified");
      equal(output.metadata.verifiedBy, null);
    }
  }
});
