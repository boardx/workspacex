import { deepStrictEqual, equal, ok } from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { test } from "node:test";
import { BoundAutomationDesignOutput } from "@repo/contracts/automation-design-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { executeQueuedTrialRuns, type ExecuteTrialRunDeps } from "../../src/application/skill/execute-trial-run";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { toOrgId } from "../../src/domain/org-id";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";
import {
  automationDesignTrialScript, isExactAutomationDesignSourceCandidate, prepareAutomationDesignTrial,
} from "../../src/application/skill/prepare-automation-design-trial";

const actor = { orgId: toOrgId("synthetic-governance-org"), userId: "member" };
const projectId = "synthetic-governance-project";
const common = { syntheticOnly: true };
const packId = "work-automation-design";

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
  const outline = upload("outline", { ...common, kind: "outline", steps: [
    { stepId: "review", intent: "request-human-review", ownerRole: "owner", evidenceRef: "note", decisionId: "d1" },
    { stepId: "propose", intent: "propose-external-effect", ownerRole: "owner", evidenceRef: "note", decisionId: "d2" },
  ] });
  const exact = upload("current-decision", { ...common, kind: "decision-reference", decisionId: "d1",
    proposalSha256: outline.ref.sha256, evidenceRef: "decision-note", reviewerRole: "reviewer" });
  const stale = upload("stale-decision", { ...common, kind: "decision-reference", decisionId: "d2",
    proposalSha256: "b".repeat(64), evidenceRef: "stale-note", reviewerRole: "owner" });
  const files = [outline, exact, stale];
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
  const request = { compatibility: "S185-project-governance-outline-v1", projectId, outline: outline.ref, decisions: [exact.ref, stale.ref] };
  return { files, sources, request, outline, exact, stale, revoke: () => { canRead = false; }, rollover: () => { current = false; } };
}

test("binds authorized exact synthetic sources but never promotes a a stale decision reference", async () => {
  const [skill, legacy] = await Promise.all([load("0.2.0"), load("0.1.0")]);
  equal(isExactAutomationDesignSourceCandidate(skill), true);
  equal(isExactAutomationDesignSourceCandidate(legacy), false);
  const { outline, exact, stale, sources, request } = fixture();
  const prepared = await prepareAutomationDesignTrial(sources, actor, JSON.stringify(request));
  ok(prepared);
  const result = await executeScript({
    script: automationDesignTrialScript(prepared).split("\n").slice(1, -1).join("\n"), timeoutMs: 10_000,
    inputFiles: skill.package.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
  });
  equal(result.exitCode, 0, result.stderr);
  deepStrictEqual(result.files.map(file => file.name), ["automation-governance-draft.json"]);
  const bytes = Buffer.from(result.files[0]!.contentBase64, "base64");
  const output = BoundAutomationDesignOutput.parse(JSON.parse(bytes.toString("utf8")));
  deepStrictEqual(output.sources, { projectId, outline: { ...outline.ref, artifactId: outline.metadata.artifactId },
    decisions: [exact, stale].map(item => ({ ...item.ref, artifactId: item.metadata.artifactId })) });
  equal(output.proposalSha256, outline.ref.sha256);
  deepStrictEqual(output.steps.map(row => row.blockers), [[], ["stale-decision-reference", "reviewer-conflicts-with-owner"]]);
  equal(output.status, "needs-resolution");
  equal(output.humanDecisionRequired, true);
  if (process.env.WORK_STACK_S185_EVIDENCE) await writeFile(process.env.WORK_STACK_S185_EVIDENCE,
    JSON.stringify({ subject: "0.2.0", output, sha256: createHash("sha256").update(bytes).digest("hex") }, null, 2) + "\n");
});

test("rejects wrong project, actor, hash, inline fields, rollover and revocation", async () => {
  const { sources, request, rollover } = fixture();
  const prepare = (input: unknown, by = actor) => prepareAutomationDesignTrial(sources, by, JSON.stringify(input));
  equal(await prepare({ ...request, projectId: "other" }), null);
  equal(await prepare(request, { ...actor, userId: "other-member" }), null);
  equal(await prepare({ ...request, approved: true }), null);
  equal(await prepare({ ...request, outline: { ...request.outline, sha256: "0".repeat(64) } }), null);
  rollover();
  equal(await prepare(request), null);
  const second = fixture();
  second.revoke();
  equal(await prepareAutomationDesignTrial(second.sources, actor, JSON.stringify(second.request)), null);
});

test("requires correct source kind, distinct artifact and cited decision IDs and checks actual bytes", async () => {
  const { files, sources, request, outline, exact } = fixture();
  const prepare = (input: unknown) => prepareAutomationDesignTrial(sources, actor, JSON.stringify(input));
  equal(await prepare({ ...request, outline: exact.ref }), null);
  equal(await prepare({ ...request, decisions: [request.decisions[0], request.decisions[0]] }), null);
  const doc = exact.document as object;
  const foreign = upload("foreign", { ...doc, decisionId: "unrelated" });
  files.push(foreign);
  equal(await prepare({ ...request, decisions: [foreign.ref] }), null);
  const alias = upload("same-artifact", doc, outline.metadata.artifactId);
  files.push(alias);
  equal(await prepare({ ...request, decisions: [alias.ref] }), null);
  exact.bytes[0] = 32;
  equal(await prepare(request), null);
});

test("exact registered S185 writes only after revalidation, with stale execution terminal", async () => {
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
      equal(artifact?.name, "automation-governance-draft.json");
      const bytes = stored.get(artifact!.objectKey);
      ok(bytes);
      const output = BoundAutomationDesignOutput.parse(JSON.parse(Buffer.from(bytes).toString("utf8")));
      deepStrictEqual(output.steps.map(step => step.blockers), [[], ["stale-decision-reference", "reviewer-conflicts-with-owner"]]);
      equal(output.status, "needs-resolution");
      equal(output.humanDecisionRequired, true);
      equal(output.sources.outline.sha256, request.outline.sha256);
    }
  }
});
