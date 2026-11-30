import { deepStrictEqual, equal, ok } from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { test } from "node:test";
import { EvidenceGapStoryOutput } from "@repo/contracts/data-storytelling-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { executeQueuedTrialRuns, type ExecuteTrialRunDeps } from "../../src/application/skill/execute-trial-run";
import { toOrgId } from "../../src/domain/org-id";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";
import { evidenceReviewTrialScript, prepareEvidenceReviewTrial } from "../../src/application/skill/prepare-evidence-review-trial";
import { prepareSynthesisGapTrial, synthesisGapTrialScript } from "../../src/application/skill/prepare-synthesis-gap-trial";
import {
  dataStoryEvidenceTrialScript, isExactDataStoryEvidenceCandidate, prepareDataStoryEvidenceTrial,
} from "../../src/application/skill/prepare-data-story-evidence-trial";
import type { TrialRunRow } from "../../src/application/skill/trial-run-async-ports";

const orgId = toOrgId("synthetic-org");
const userId = "synthetic-member";
const actor = { orgId, userId };
const projectId = "synthetic-story";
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

const [reviewPin, synthesisPin, storyPin, legacy] = await Promise.all([
  load("work-evidence-review", "0.1.0", "pinned-s171"),
  load("work-research-synthesis", "0.1.0", "pinned-s063"),
  load("work-data-storytelling", "0.2.0", "pinned-s172"),
  load("work-data-storytelling", "0.1.0", "pinned-s172-legacy"),
]);
async function execute(skill: typeof storyPin, text: string) {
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
  const quote = "metric=orders; scope=team; period=weekly; unit=items; value=18";
  const source = { versionId: "weekly-v1", contentHash: sha(Buffer.from(quote)),
    anchor: { kind: "utf8-byte-range", start: 0, end: Buffer.byteLength(quote) } };
  const reviewInput = JSON.stringify({
    compatibility: "S171-project-evidence-trial-v1", projectId, syntheticOnly: true,
    claims: [{ claimId: "weekly", metric: "orders", scope: "team", period: "weekly", value: 18, unit: "items" }],
    observations: [{ evidenceId: "weekly-capture", claimId: "weekly", quote, source }],
  });
  let current = true;
  let allowed = true;
  const rows = new Map<string, TrialRunRow>();
  const objects = new Map<string, Uint8Array>();
  const deps: Parameters<typeof prepareDataStoryEvidenceTrial>[0] = {
    sources: { readCurrentBytes: async (org, user, project, ref) => {
      if (!allowed || !current || org !== orgId || user !== userId || project !== projectId ||
          ref.versionId !== source.versionId || ref.expectedSha256 !== source.contentHash) throw Error("denied");
      return { bytes: Buffer.from(quote), metadata: {
        versionId: source.versionId, contentHash: source.contentHash, artifactId: "weekly-artifact", sizeBytes: Buffer.byteLength(quote),
      } };
    } },
    store: { findForActor: async query => query.orgId === orgId && query.actorId === userId ? rows.get(query.id) ?? null : null },
    runs: { readPinnedSkills: async (org, pins) => org === orgId ? [reviewPin, synthesisPin].filter(pin => pins.includes(pin.versionId)) : [] },
    objects: { get: async key => objects.get(key) ?? null },
  };
  const save = async (id: string, pin: typeof storyPin, sampleInput: string, script: string) => {
    const { name, bytes } = await execute(pin, script);
    const objectKey = `skill-trial-runs/${id}/${name}`;
    rows.set(id, { id, actorId: userId, versionId: pin.versionId, sampleInput, status: "succeeded",
      output: null, durationMs: null, tokens: null, failureCode: null, failureStderr: null, attempts: 1,
      artifacts: [{ name, mime: "application/json", objectKey, sizeBytes: bytes.length }] });
    objects.set(objectKey, bytes);
    return { trialRunId: id, versionId: pin.versionId, sha256: sha(bytes) };
  };
  const reviewed = await prepareEvidenceReviewTrial(deps.sources, actor, reviewInput);
  ok(reviewed);
  const review = await save("review-trial", reviewPin, reviewInput, evidenceReviewTrialScript(reviewed));
  const synthesisInput = JSON.stringify({
    compatibility: "S063-saved-evidence-gap-v1", projectId,
    reviewTrialRunId: review.trialRunId, reviewVersionId: review.versionId, expectedSha256: review.sha256,
  });
  const gap = await prepareSynthesisGapTrial(deps, actor, synthesisInput);
  ok(gap);
  const synthesis = await save("synthesis-trial", synthesisPin, synthesisInput, synthesisGapTrialScript(gap));
  const request = { compatibility: "S172-current-evidence-gap-v1", projectId, review, synthesis,
    question: "What are the synthetic weekly observations?", audience: { level: "manager", numeracy: "low", timeBudget: "60s" },
    locale: "en-US", format: "narrative-md" };
  return { deps, request, rows, objects, synthesisInput, rollover: () => { current = false; }, revoke: () => { allowed = false; },
    corrupt: () => { objects.get(rows.get(synthesis.trialRunId)!.artifacts[0]!.objectKey)![0] = 32; } };
}

test("uses actual packaged S171 and S063 outputs, then emits only conservative unresolved evidence", async () => {
  equal(isExactDataStoryEvidenceCandidate(storyPin), true);
  equal(isExactDataStoryEvidenceCandidate(legacy), false);
  const { deps, request } = await fixture();
  const prepared = await prepareDataStoryEvidenceTrial(deps, actor, JSON.stringify(request));
  ok(prepared);
  const result = await execute(storyPin, dataStoryEvidenceTrialScript(prepared));
  const output = EvidenceGapStoryOutput.parse(JSON.parse(result.bytes.toString("utf8")));
  equal(output.projectId, projectId);
  equal(output.mode, "evidence-readout");
  equal(output.governingMessage.messageKind, "no-conclusion");
  deepStrictEqual(output.upstream, { S171: request.review, S063: request.synthesis });
  deepStrictEqual(output.unansweredQuestionIds, ["weekly"]);
  deepStrictEqual(output.beats, []);
  equal(output.rendered.includes("18"), false);
  equal(output.requiresHumanReview, true);
  if (process.env.WORK_STACK_S172_EVIDENCE) await writeFile(process.env.WORK_STACK_S172_EVIDENCE,
    JSON.stringify({ subject: "0.2.0", output, sha256: sha(result.bytes) }, null, 2) + "\n");
});

test("rejects wrong actor/project/pin/digest or an unrelated purported sibling receipt", async () => {
  const { deps, request } = await fixture();
  const prepare = (raw: unknown, by = actor) => prepareDataStoryEvidenceTrial(deps, by, JSON.stringify(raw));
  equal(await prepare(request, { ...actor, userId: "other-member" }), null);
  equal(await prepare({ ...request, projectId: "other-project" }), null);
  equal(await prepare({ ...request, review: { ...request.review, trialRunId: "unrelated-trial" } }), null);
  equal(await prepare({ ...request, review: { ...request.review, sha256: "0".repeat(64) } }), null);
  equal(await prepare({ ...request, synthesis: { ...request.synthesis, versionId: "old-pin" } }), null);
  equal(await prepare({ ...request, synthesis: request.review }), null);
  equal(await prepare({ ...request, conclusions: ["not allowed"] }), null);
});

test("revalidates underlying source rollover, revocation and stored artifact bytes", async () => {
  for (const invalidate of ["rollover", "revoke", "corrupt"] as const) {
    const item = await fixture();
    item[invalidate]();
    equal(await prepareDataStoryEvidenceTrial(item.deps, actor, JSON.stringify(item.request)), null);
  }
});


test("exact registered S172 writes only after revalidation, with stale execution terminal", async () => {
  for (const stale of [false, true]) {
    const { deps, request, rollover } = await fixture();
    const skill = storyPin;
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
      runs: { readPinnedSkills: async (org, ids) => org === orgId && ids[0] === skill.versionId ? [skill] : [reviewPin, synthesisPin].filter(pin => org === orgId && ids.includes(pin.versionId)) },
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
      equal(artifact?.name, "data-story-evidence-gap-draft.json");
      const bytes = stored.get(artifact!.objectKey);
      ok(bytes);
      const output = EvidenceGapStoryOutput.parse(JSON.parse(Buffer.from(bytes).toString("utf8")));
      equal(output.governingMessage.messageKind, "no-conclusion");
      deepStrictEqual(output.beats, []);
      deepStrictEqual(output.upstream, { S171: request.review, S063: request.synthesis });
    }
  }
});

test("S063 requires the exact actor-owned run and rejects rehashed descriptive relation substitutions", async () => {
  const { deps, rows, objects, synthesisInput } = await fixture();
  const valid = await prepareSynthesisGapTrial(deps, actor, synthesisInput);
  ok(valid);
  const original = rows.get(valid.upstream.trialRunId)!;
  rows.set(original.id, { ...original, actorId: "somebody-else" });
  equal(await prepareSynthesisGapTrial(deps, actor, synthesisInput), null);
  rows.set(original.id, { ...original, id: "different-run" });
  equal(await prepareSynthesisGapTrial(deps, actor, synthesisInput), null);

  const artifact = original.artifacts[0]!;
  const report = JSON.parse(Buffer.from(objects.get(artifact.objectKey)!).toString("utf8"));
  report.claims[0].links[0].relation = "contradicts";
  const tampered = Buffer.from(JSON.stringify(report));
  rows.set(original.id, { ...original, artifacts: [{ ...artifact, sizeBytes: tampered.length }] });
  objects.set(artifact.objectKey, tampered);
  equal(await prepareSynthesisGapTrial(deps, actor, JSON.stringify({
    ...JSON.parse(synthesisInput), expectedSha256: sha(tampered),
  })), null);
});

test("W009 returns a source-bound stop for selected comparison cells without running S063", async () => {
  const { deps, request, revoke } = await fixture();
  const { DecisionFramingInput, DecisionFramingOutput } = await import("@repo/contracts/decision-framing-preview");
  const { StandardContextService } = await import("../../src/application/agent-run/standard-context-tools");
  const reads: string[] = [];
  const scenarioActor = { ...actor, projectId, threadId: "private-draft-thread" };
  const service = new StandardContextService(
    undefined as never, undefined as never, undefined as never, undefined, undefined, undefined,
    { ...deps, store: { findForActor: async args => { reads.push(args.id); return deps.store.findForActor(args); } } },
  );
  const preparation = DecisionFramingInput.parse({
    request: "Compare the supply choices", options: [{ optionId: "keep", isBaseline: true, title: "Keep" },
      { optionId: "change", title: "Change" }],
    criteria: [{ criterionId: "volume", label: "Volume", direction: "higher-better" }],
    comparisonEvidence: {
      trialRunId: request.review.trialRunId, versionId: request.review.versionId, expectedSha256: request.review.sha256,
      cells: [{ optionId: "change", criterionId: "volume", claimId: "weekly" }],
    },
  });
  const output = DecisionFramingOutput.parse(await service.decisionFraming(scenarioActor, preparation, true));
  ok(output.status === "draft");
  deepStrictEqual(output.draft.comparisonStop, {
    scope: "selected-comparison-cells-only", status: "insufficient-evidence", reviewedEvidenceAvailable: false,
    receipt: request.review,
    cells: [{ optionId: "change", criterionId: "volume", claimId: "weekly", evidenceNeededToUpgrade: "independent-claim-review" }],
  });
  equal(output.draft.recommendation, "no-recommendation");
  deepStrictEqual(reads, [request.review.trialRunId]);
  equal((await service.decisionFraming(scenarioActor, preparation, false)).status, "unavailable");
  const comparisonEvidence = preparation.comparisonEvidence!;
  equal((await service.decisionFraming(scenarioActor, { ...preparation, comparisonEvidence: {
    ...comparisonEvidence, cells: [{ ...comparisonEvidence.cells[0]!, claimId: "unknown" }],
  } }, true)).status, "unavailable");
  equal((await service.decisionFraming(scenarioActor, { ...preparation, comparisonEvidence: {
    ...comparisonEvidence, cells: [comparisonEvidence.cells[0]!, comparisonEvidence.cells[0]!],
  } }, true)).status, "unavailable");
  revoke();
  equal((await service.decisionFraming(scenarioActor, preparation, true)).status, "unavailable");
});
