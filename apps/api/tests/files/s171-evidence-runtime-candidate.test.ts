import { createHash, randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { DecisionFramingInput } from "@repo/contracts/decision-framing-preview";
import { STANDARD_CONTEXT_SERVICE, type StandardContextService } from "../../src/application/agent-run/standard-context-tools";
import { SynthesisGapOutput } from "@repo/contracts/synthesis-gap-candidate";
import { SyntheticEvidenceReviewInput, SyntheticEvidenceReviewOutput } from "@repo/contracts/evidence-review-candidate";
import { addOrgMember, addProjectMember, ensureDatabase, migrateOnce, resetOrgs, seedOrg } from "../support/db";
import { importWorkPack } from "../work-skill/support/catalog-fixture";
import { AGENT_RUN_STORE, type AgentRunStore, type ModelCallPort } from "../../src/application/agent-run/ports";
import { ARTIFACT_REPOSITORY, OBJECT_STORE, type ArtifactRepository, type ObjectStore } from "../../src/application/artifact/ports";
import { materializeArtifact } from "../../src/application/artifact/materialize-artifact";
import { executeQueuedTrialRuns } from "../../src/application/skill/execute-trial-run";
import { SKILL_TRIAL_RUN_STORE, type SkillTrialRunStore } from "../../src/application/skill/trial-run-async-ports";
import { PROJECT_SOURCE_BYTES } from "../../src/application/skill/prepare-evidence-review-trial";
import type { CurrentProjectSourceBytes } from "../../src/application/work-content/project-source-reader";
import { toOrgId } from "../../src/domain/org-id";
import { executeScript } from "../../../skill-sandbox/src/execute-script";

const orgId = toOrgId("r78-evidence-" + randomUUID());
const projectId = "p-" + orgId;
const actor = { orgId, projectId, userId: "member" };
const headers = (user: string) => ({ "content-type": "application/json", "x-kernel-test-principal": `${user}:${orgId}` });
let app: Awaited<ReturnType<typeof import("../../src/main")["createApp"]>>;
let base: string;
let versionId: string;
let synthesisVersionId: string;

beforeAll(async () => {
  await ensureDatabase();
  await migrateOnce();
  await seedOrg({ orgId, projectId });
  for (const user of ["member", "other"]) await addOrgMember(orgId, user, "consultant", null);
  await addOrgMember(orgId, "admin", "admin", null);
  await addProjectMember(orgId, projectId, actor.userId, "member", null);
  Object.assign(process.env, {
    KERNEL_ALLOW_TEST_PRINCIPAL: "1", KERNEL_QUIET: "1", KERNEL_AGENT_RUN_AUTOSTART: "0",
    KERNEL_SKILL_TRIALRUN_AUTOSTART: "0", SKILL_STARTER_PACK_ROOT: resolve("../../skills/starter-packs"),
  });
  app = await (await import("../../src/main")).createApp();
  await app.listen(0, "127.0.0.1");
  base = await app.getUrl();
  const imported = await importWorkPack(base, `admin:${orgId}`, "work-evidence-review", "0.1.0");
  expect(imported.versionIds).toHaveLength(1);
  [versionId] = imported.versionIds as [string];
  const synthesis = await importWorkPack(base, `admin:${orgId}`, "work-research-synthesis", "0.1.0");
  expect(synthesis.versionIds).toHaveLength(1);
  [synthesisVersionId] = synthesis.versionIds as [string];
}, 120_000);

afterAll(async () => {
  await app?.close();
  await resetOrgs(orgId);
});

it("executes the exact candidate on byte-verified synthetic records and persists bounded claim relations", async () => {
  const objects = app.get<ObjectStore>(OBJECT_STORE);
  const artifacts = app.get<ArtifactRepository>(ARTIFACT_REPOSITORY);
  const projectSources = app.get<CurrentProjectSourceBytes>(PROJECT_SOURCE_BYTES);
  const dimensions = { metric: "processed", scope: "pilot", period: "week-01", unit: "items" };
  const claims = [18, 19, 20].map(value => ({ ...dimensions, claimId: `claim-${value}`, value }));
  const observations = [];
  const files = { store: objects, repo: artifacts, ids: { next: () => randomUUID() } };
  let firstArtifactId = "";
  for (const [index, claim] of claims.entries()) {
    const scope = index === 2 ? "another-group" : dimensions.scope;
    const quote = `metric=processed; scope=${scope}; period=week-01; unit=items; value=18`;
    const file = await materializeArtifact(files, {
      orgId, projectId, actorId: actor.userId, source: "upload", title: "Synthetic observations",
      parts: { original: Buffer.from(quote) },
    });
    if (index === 0) firstArtifactId = file.artifactId;
    observations.push({
      claimId: claim.claimId, evidenceId: `source-${index}`, quote,
      source: { versionId: file.versionId, contentHash: file.contentHash,
        anchor: { kind: "utf8-byte-range", start: 0, end: Buffer.byteLength(quote) } },
    });
  }
  const input = SyntheticEvidenceReviewInput.parse({ syntheticOnly: true, claims, observations });
  const envelope = { ...input, compatibility: "S171-project-evidence-trial-v1", projectId };
  const submit = (user: string, sample: unknown = envelope) => fetch(`${base}/skill-versions/${versionId}/trial-run`, {
    method: "POST", headers: headers(user), body: JSON.stringify({ versionId, sampleInput: JSON.stringify(sample) }),
  });
  const outsider = await submit("other");
  expect(outsider.status).toBe(404);
  const raw = await submit(actor.userId, input);
  const forged = await submit(actor.userId, {
    ...envelope, observations: [{ ...input.observations[0], status: "verified-verbatim" }],
  });
  const wrongQuote = await submit(actor.userId, {
    ...envelope, observations: [{ ...input.observations[0], quote: "Not the uploaded record" }],
  });
  expect([raw.status, forged.status, wrongQuote.status]).toEqual([404, 404, 404]);
  const run = await submit(actor.userId);
  expect(run.status, await run.clone().text()).toBe(201);
  const { asyncTaskId } = await run.json();
  const runs = app.get<AgentRunStore>(AGENT_RUN_STORE);
  const store = app.get<SkillTrialRunStore>(SKILL_TRIAL_RUN_STORE);
  const [loaded] = await runs.readPinnedSkills(orgId, [versionId]);
  const [loadedSynthesis] = await runs.readPinnedSkills(orgId, [synthesisVersionId]);
  expect(loaded?.content).toContain("version: 1.0.1");
  const method = loaded?.package?.files.find(file => file.path === "scripts/review.cjs");
  expect(method).toBeDefined();
  const gapMethod = loadedSynthesis?.package?.files.find(file => file.path === "scripts/gaps.cjs");
  expect(gapMethod).toBeDefined();

  let called = 0;
  const tick = () => executeQueuedTrialRuns({
    store, objects, runs, projectSources,
    model: { complete: async () => { throw new Error("S171 should not call a model"); } } as ModelCallPort,
    sandbox: { run: async call => {
      called++;
      const expected = called === 1 ? method : gapMethod;
      expect(call.inputFiles?.find(file => file.name === expected?.path)?.contentBase64).toBe(expected?.contentBase64);
      return executeScript(call);
    } }, modelProvider: "unused", modelId: "", log: () => undefined,
  }, { orgId });
  await tick();
  expect(called).toBe(1);
  const saved = await store.findForActor({ orgId, actorId: actor.userId, id: asyncTaskId });
  expect(saved?.status, saved?.failureStderr ?? "").toBe("succeeded");
  expect(saved?.versionId).toBe(versionId);
  expect(saved?.artifacts).toHaveLength(1);
  const bytes = await objects.get(saved!.artifacts[0]!.objectKey);
  expect(bytes).toBeTruthy();
  const output = SyntheticEvidenceReviewOutput.parse(JSON.parse(Buffer.from(bytes!).toString("utf8")));
  expect(output.claims.map(claim => claim.links[0]?.relation)).toEqual(["supports", "contradicts", "irrelevant"]);
  expect(output.claims.every(claim => claim.certainty === "insufficient" && claim.allowedAssertion === "omit")).toBe(true);
  expect(output.claims.map(claim => claim.links[0]?.source)).toEqual(input.observations.map(item => item.source));
  const read = (user: string) => fetch(`${base}/skill-trial-runs/${asyncTaskId}`, { headers: headers(user) });
  const persisted = await read(actor.userId);
  expect(persisted.status).toBe(200);
  const readback = await persisted.json();
  expect(await (await read(actor.userId)).json()).toEqual(readback);
  expect((await read("other")).status).toBe(404);

  const reviewSha256 = createHash("sha256").update(bytes!).digest("hex");
  const gapRequest = {
    compatibility: "S063-saved-evidence-gap-v1", projectId,
    reviewTrialRunId: asyncTaskId, reviewVersionId: versionId, expectedSha256: reviewSha256,
  };
  const submitGap = (user: string, input: unknown = gapRequest) => fetch(`${base}/skill-versions/${synthesisVersionId}/trial-run`, {
    method: "POST", headers: headers(user), body: JSON.stringify({ versionId: synthesisVersionId, sampleInput: JSON.stringify(input) }),
  });
  const refusals = {
    other: (await submitGap("other")).status,
    wrongVersion: (await submitGap(actor.userId, { ...gapRequest, reviewVersionId: synthesisVersionId })).status,
    wrongProject: (await submitGap(actor.userId, { ...gapRequest, projectId: "another-project" })).status,
    wrongDigest: (await submitGap(actor.userId, { ...gapRequest, expectedSha256: "0".repeat(64) })).status,
  };
  expect(Object.values(refusals)).toEqual([404, 404, 404, 404]);
  const gapResponse = await submitGap(actor.userId);
  expect(gapResponse.status, await gapResponse.clone().text()).toBe(201);
  const gapRunId = (await gapResponse.json()).asyncTaskId;
  await tick();
  expect(called).toBe(2);
  const gapSaved = await store.findForActor({ orgId, actorId: actor.userId, id: gapRunId });
  expect(gapSaved?.status, gapSaved?.failureStderr ?? "").toBe("succeeded");
  expect(gapSaved?.artifacts).toHaveLength(1);
  const gapBytes = await objects.get(gapSaved!.artifacts[0]!.objectKey);
  const gapOutput = SynthesisGapOutput.parse(JSON.parse(Buffer.from(gapBytes!).toString("utf8")));
  expect(gapOutput).toEqual({
    scope: "synthetic-reviewed-evidence-gaps",
    upstream: { trialRunId: asyncTaskId, versionId, sha256: reviewSha256 },
    findings: [],
    unansweredQuestions: claims.map(claim => ({ questionId: claim.claimId, why: "insufficient" })),
  });
  const readGap = (user: string) => fetch(`${base}/skill-trial-runs/${gapRunId}`, { headers: headers(user) });
  const gapReadback = await readGap(actor.userId);
  expect(gapReadback.status).toBe(200);
  const gapStored = await gapReadback.json();
  expect(await (await readGap(actor.userId)).json()).toEqual(gapStored);
  expect((await readGap("other")).status).toBe(404);
  const contextService = app.get<StandardContextService>(STANDARD_CONTEXT_SERVICE);
  const context = { orgId, projectId, userId: actor.userId, threadId: "synthetic-private-project-chat" };
  const gapFraming = DecisionFramingInput.parse({
    request: "Prepare evidence gaps",
    gapReceipt: { trialRunId: gapRunId, versionId: synthesisVersionId,
      expectedSha256: createHash("sha256").update(gapBytes!).digest("hex") },
  });
  const currentDraft = await contextService.decisionFraming(context, gapFraming, true);
  expect(currentDraft).toMatchObject({ status: "draft", draft: {
    evidenceReviewed: false, recommendation: "no-recommendation", evidenceGaps: { report: gapOutput },
  } });
  expect(await contextService.decisionFraming({ ...context, userId: "other" }, gapFraming, true)).toEqual({ status: "unavailable" });
  expect(await contextService.decisionFraming(context, gapFraming, false)).toEqual({ status: "unavailable" });

  const queuedGap = await submitGap(actor.userId);
  expect(queuedGap.status).toBe(201);
  const staleGapId = (await queuedGap.json()).asyncTaskId;

  const queued = await submit(actor.userId);
  expect(queued.status).toBe(201);
  const staleId = (await queued.json()).asyncTaskId;
  await materializeArtifact(files, {
    orgId, projectId, actorId: actor.userId, source: "upload", artifactId: firstArtifactId,
    title: "Synthetic observations", parts: { original: Buffer.from("A newer synthetic observation") },
  });
  const staleDraft = await contextService.decisionFraming(context, gapFraming, true);
  expect(staleDraft).toEqual({ status: "unavailable" });
  expect((await readGap(actor.userId)).status).toBe(200);
  const staleGapSubmit = await submitGap(actor.userId);
  expect(staleGapSubmit.status).toBe(404);
  const staleSubmit = await submit(actor.userId);
  expect(staleSubmit.status).toBe(404);
  await tick();
  expect(called).toBe(2);
  const expiredGap = await store.findForActor({ orgId, actorId: actor.userId, id: staleGapId });
  expect(expiredGap).toMatchObject({ status: "failed", failureCode: "DEPENDENCY_UNAVAILABLE", artifacts: [] });
  expect(await objects.get(`skill-trial-runs/${staleGapId}/evidence-gaps.json`)).toBeNull();
  const expired = await store.findForActor({ orgId, actorId: actor.userId, id: staleId });
  expect(expired).toMatchObject({ status: "failed", failureCode: "DEPENDENCY_UNAVAILABLE", artifacts: [] });
  expect(await objects.get(`skill-trial-runs/${staleId}/comparison.json`)).toBeNull();

  if (process.env.WORK_STACK_R81_EVIDENCE) {
    await writeFile(process.env.WORK_STACK_R81_EVIDENCE, JSON.stringify({
      versionId, methodDigest: method?.digest, asyncTaskId, output, readback,
      synthesisVersionId, gapRunId, gapOutput, gapStored, refusals, currentDraft, staleDraft, staleGapStatus: staleGapSubmit.status,
      expiredGap: { id: staleGapId, status: expiredGap?.status, artifacts: expiredGap?.artifacts },
      rejected: { outsider: outsider.status, raw: raw.status, forged: forged.status, wrongQuote: wrongQuote.status, stale: staleSubmit.status },
      expired: { id: staleId, status: expired?.status, code: expired?.failureCode, artifacts: expired?.artifacts }, sandboxCalls: called,
      sha256: createHash("sha256").update(bytes!).digest("hex"),
    }, null, 2) + "\n");
  }
}, 60_000);
