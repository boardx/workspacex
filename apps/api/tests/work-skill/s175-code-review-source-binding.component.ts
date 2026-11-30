import { deepStrictEqual, equal, ok } from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { test } from "node:test";
import { BoundCodeReviewEvidenceOutput } from "@repo/contracts/code-review-evidence-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { executeQueuedTrialRuns, type ExecuteTrialRunDeps } from "../../src/application/skill/execute-trial-run";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { toOrgId } from "../../src/domain/org-id";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";
import {
  codeReviewEvidenceTrialScript, isExactCodeReviewEvidenceSourceCandidate, prepareCodeReviewEvidenceTrial,
} from "../../src/application/skill/prepare-code-review-evidence-trial";

const actor = { orgId: toOrgId("synthetic-review-org"), userId: "member" };
const projectId = "synthetic-review-project";
const common = { syntheticOnly: true, changeId: "catalog-filter" };
const packId = "work-code-review-evidence";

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
  const revisionSha256 = "a".repeat(64);
  const revision = upload("revision", { ...common, kind: "revision", revisionSha256, requiredChecks: [
    { checkId: "response", area: "public-behavior" }, { checkId: "scope", area: "error-handling" },
  ] });
  const exact = upload("exact", { ...common, kind: "receipt", checkId: "response", revisionSha256, outcome: "pass" });
  const stale = upload("stale", { ...common, kind: "receipt", checkId: "scope", revisionSha256: "b".repeat(64), outcome: "pass" });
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
  const request = { compatibility: "S175-project-functional-review-v1", projectId, revision: revision.ref, receipts: [exact.ref, stale.ref] };
  return { files, sources, request, revision, exact, stale, revoke: () => { canRead = false; }, rollover: () => { current = false; } };
}

test("binds authorized exact synthetic sources but never promotes a stale passing receipt", async () => {
  const [skill, legacy] = await Promise.all([load("0.2.0"), load("0.1.0")]);
  equal(isExactCodeReviewEvidenceSourceCandidate(skill), true);
  equal(isExactCodeReviewEvidenceSourceCandidate(legacy), false);
  const { revision, exact, stale, sources, request } = fixture();
  const prepared = await prepareCodeReviewEvidenceTrial(sources, actor, JSON.stringify(request));
  ok(prepared);
  const result = await executeScript({
    script: codeReviewEvidenceTrialScript(prepared).split("\n").slice(1, -1).join("\n"), timeoutMs: 10_000,
    inputFiles: skill.package.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
  });
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["functional-code-review-draft.json"]);
  const bytes = Buffer.from(result.files[0]!.contentBase64, "base64");
  const output = BoundCodeReviewEvidenceOutput.parse(JSON.parse(bytes.toString("utf8")));
  deepStrictEqual(output.sources, { projectId, revision: { ...revision.ref, artifactId: revision.metadata.artifactId },
    receipts: [exact, stale].map(item => ({ ...item.ref, artifactId: item.metadata.artifactId })) });
  deepStrictEqual(output.checks.map(row => [row.status, row.receipt?.outcome]), [["pass", "pass"], ["stale-revision", "pass"]]);
  equal(output.checks[0]?.receipt?.receiptSha256, exact.ref.sha256);
  equal(output.reviewState, "needs-resolution");
  equal(output.humanDecisionRequired, true);
  if (process.env.WORK_STACK_S175_EVIDENCE) await writeFile(process.env.WORK_STACK_S175_EVIDENCE,
    JSON.stringify({ subject: "0.2.0", output, sha256: createHash("sha256").update(bytes).digest("hex") }, null, 2) + "\n");
});

test("rejects wrong project, actor, hash, inline fields, rollover and revocation", async () => {
  const { sources, request, rollover } = fixture();
  const prepare = (input: unknown, by = actor) => prepareCodeReviewEvidenceTrial(sources, by, JSON.stringify(input));
  equal(await prepare({ ...request, projectId: "other" }), null);
  equal(await prepare(request, { ...actor, userId: "other-member" }), null);
  equal(await prepare({ ...request, requiredChecks: [] }), null);
  equal(await prepare({ ...request, revision: { ...request.revision, sha256: "0".repeat(64) } }), null);
  rollover();
  equal(await prepare(request), null);
  const second = fixture();
  second.revoke();
  equal(await prepareCodeReviewEvidenceTrial(second.sources, actor, JSON.stringify(second.request)), null);
});

test("requires correct source kind, distinct artifact and matching change ID and checks actual bytes", async () => {
  const { files, sources, request, revision, exact } = fixture();
  const prepare = (input: unknown) => prepareCodeReviewEvidenceTrial(sources, actor, JSON.stringify(input));
  equal(await prepare({ ...request, revision: exact.ref }), null);
  equal(await prepare({ ...request, receipts: [request.receipts[0], request.receipts[0]] }), null);
  const doc = exact.document as object;
  const foreign = upload("foreign", { ...doc, changeId: "other-change" });
  files.push(foreign);
  equal(await prepare({ ...request, receipts: [foreign.ref] }), null);
  const alias = upload("same-artifact", doc, revision.metadata.artifactId);
  files.push(alias);
  equal(await prepare({ ...request, receipts: [alias.ref] }), null);
  exact.bytes[0] = 32;
  equal(await prepare(request), null);
});

test("exact registered S175 writes only after revalidation, with stale execution terminal", async () => {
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
      equal(artifact?.name, "functional-code-review-draft.json");
      const bytes = stored.get(artifact!.objectKey);
      ok(bytes);
      const output = BoundCodeReviewEvidenceOutput.parse(JSON.parse(Buffer.from(bytes).toString("utf8")));
      deepStrictEqual(output.checks.map(check => check.status), ["pass", "stale-revision"]);
      equal(output.reviewState, "needs-resolution");
      equal(output.humanDecisionRequired, true);
      equal(output.sources.revision.sha256, request.revision.sha256);
    }
  }
});
