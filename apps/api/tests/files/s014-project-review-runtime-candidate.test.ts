import { createHash, randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { BoundDocumentReviewOutput } from "@repo/contracts/document-review-candidate";
import { addOrgMember, addProjectMember, asApp, ensureDatabase, migrateOnce, resetOrgs, seedOrg } from "../support/db";
import { importWorkPack } from "../work-skill/support/catalog-fixture";
import { ARTIFACT_REPOSITORY, OBJECT_STORE, type ArtifactRepository, type ObjectStore } from "../../src/application/artifact/ports";
import { AGENT_RUN_STORE, type AgentRunStore } from "../../src/application/agent-run/ports";
import { executeQueuedTrialRuns } from "../../src/application/skill/execute-trial-run";
import { SKILL_TRIAL_RUN_STORE, type SkillTrialRunStore } from "../../src/application/skill/trial-run-async-ports";
import { toOrgId } from "../../src/domain/org-id";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { materializeArtifact } from "../../src/application/artifact/materialize-artifact";
import { PROJECT_SOURCE_BYTES } from "../../src/application/skill/prepare-evidence-review-trial";
import type { CurrentProjectSourceBytes } from "../../src/application/work-content/project-source-reader";


const orgId = toOrgId("r99-review-" + randomUUID());
const projectId = "p-" + orgId;
const actor = { orgId, projectId, userId: "member" };
const headers = (user: string) => ({ "content-type": "application/json", "x-kernel-test-principal": `${user}:${orgId}` });
let app: Awaited<ReturnType<typeof import("../../src/main")["createApp"]>>;
let base: string;
let versionId: string;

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
  const imported = await importWorkPack(base, `admin:${orgId}`, "work-document-review", "0.2.0");
  expect(imported.versionIds).toHaveLength(1);
  [versionId] = imported.versionIds as [string];
}, 120_000);

afterAll(async () => {
  await app?.close();
  await resetOrgs(orgId);
});


it("reviews two authorized sources and discards output when the standard changes", async () => {
  const objects = app.get<ObjectStore>(OBJECT_STORE);
  const runs = app.get<AgentRunStore>(AGENT_RUN_STORE);
  const store = app.get<SkillTrialRunStore>(SKILL_TRIAL_RUN_STORE);
  const files = { store: objects, repo: app.get<ArtifactRepository>(ARTIFACT_REPOSITORY), ids: { next: () => randomUUID() } };
  const upload = (text: string, title: string, artifactId?: string) => materializeArtifact(files, {
    orgId, projectId, actorId: actor.userId, source: "upload", artifactId,
    title, parts: { original: Buffer.from(text) },
  });
  const locator = (row: Awaited<ReturnType<typeof upload>>) => ({ versionId: row.versionId, sha256: row.contentHash });
  const doc = await upload("A reviewer must sign.\nSend to the queue.\n", "Synthetic document");
  const std = {
    standardId: "review-checklist", standardVersion: "1",
    criteria: [
      { criterionId: "reviewer", blockId: "L1", requiredText: "reviewer must sign" },
      { criterionId: "date", blockId: "L2", requiredText: "Date of review:" },
    ],
  };
  const standard = await upload(JSON.stringify(std), "Synthetic standard");
  const request = {
    compatibility: "S014-project-review-v1", projectId, document: locator(doc), standard: locator(standard),
  };
  const submit = (user: string, input: unknown = request) => fetch(`${base}/skill-versions/${versionId}/trial-run`, {
    method: "POST", headers: headers(user), body: JSON.stringify({ versionId, sampleInput: JSON.stringify(input) }),
  });
  const denied = {
    outsider: (await submit("other")).status,
    digest: (await submit(actor.userId, { ...request, standard: { ...request.standard, sha256: "0".repeat(64) } })).status,
    missingStandard: (await submit(actor.userId, { ...request, standard: undefined })).status,
  };
  expect(denied).toEqual({ outsider: 404, digest: 404, missingStandard: 404 });
  const accepted = await submit(actor.userId);
  expect(accepted.status, await accepted.clone().text()).toBe(201);
  const { asyncTaskId } = await accepted.json();
  const [skill] = await runs.readPinnedSkills(orgId, [versionId]);
  expect(skill?.content).toContain("version: 2.0.0");
  const method = skill?.package?.files.find(item => item.path === "scripts/review.cjs");
  expect(method).toBeDefined();

  let sandboxCalls = 0;
  let modelCalls = 0;
  const tick = (afterSandbox?: () => Promise<unknown>) => executeQueuedTrialRuns({
    store, objects, runs, projectSources: app.get<CurrentProjectSourceBytes>(PROJECT_SOURCE_BYTES),
    model: { complete: async () => { modelCalls++; throw new Error("Unexpected model call"); } },
    sandbox: { run: async call => {
      sandboxCalls++;
      expect(call.inputFiles?.find(item => item.name === "scripts/review.cjs")?.contentBase64).toBe(method!.contentBase64);
      const result = await executeScript(call);
      await afterSandbox?.();
      return result;
    } }, modelProvider: "unused", modelId: "", log: () => undefined,
  }, { orgId });

  expect(await tick()).toBe(1);
  const saved = await store.findForActor({ orgId, actorId: actor.userId, id: asyncTaskId });
  expect(saved).toMatchObject({ status: "succeeded", versionId, artifacts: [{ name: "document-review-draft.json" }] });
  const bytes = await objects.get(saved!.artifacts[0]!.objectKey);
  expect(bytes).toBeTruthy();
  const output = BoundDocumentReviewOutput.parse(JSON.parse(Buffer.from(bytes!).toString("utf8")));
  expect(output).toMatchObject({
    status: "pending-review", artifactVersionId: doc.versionId, parseCoverage: 1, notReviewed: [],
    sources: {
      projectId, document: { ...locator(doc), artifactId: doc.artifactId },
      standard: { ...locator(standard), artifactId: standard.artifactId },
    },
    reviewStandard: { standardId: "review-checklist", standardVersion: "1" },
    criteria: [
      { criterionId: "reviewer", status: "met", anchor: { blockId: "L1", quote: "reviewer must sign" } },
      { criterionId: "date", status: "not-met", anchor: { blockId: "L2", quote: "", absenceNote: expect.any(String) } },
    ],
  });
  const read = (user: string) => fetch(`${base}/skill-trial-runs/${asyncTaskId}`, { headers: headers(user) });
  const firstRead = await read(actor.userId);
  expect(firstRead.status).toBe(200);
  const readback = await firstRead.json();
  expect(await (await read(actor.userId)).json()).toEqual(readback);
  expect((await read("other")).status).toBe(404);

  const pending = await submit(actor.userId);
  expect(pending.status).toBe(201);
  const staleId = (await pending.json()).asyncTaskId;
  let revised: Awaited<ReturnType<typeof upload>> | undefined;
  expect(await tick(async () => {
    revised = await upload(JSON.stringify({ ...std, standardVersion: "2" }), "Synthetic standard", standard.artifactId);
  })).toBe(1);
  expect(revised?.versionId).not.toBe(standard.versionId);
  const stale = await store.findForActor({ orgId, actorId: actor.userId, id: staleId });
  expect(stale).toMatchObject({ status: "failed", failureCode: "DEPENDENCY_UNAVAILABLE", artifacts: [] });
  expect(await objects.get(`skill-trial-runs/${staleId}/document-review-draft.json`)).toBeNull();
  expect((await submit(actor.userId)).status).toBe(404);

  const corrected = await submit(actor.userId, {
    ...request, standard: locator(revised!),
  });
  expect(corrected.status).toBe(201);
  const correctedId = (await corrected.json()).asyncTaskId;
  expect(await tick()).toBe(1);
  const correctedRun = await store.findForActor({ orgId, actorId: actor.userId, id: correctedId });
  expect(correctedRun?.status).toBe("succeeded");
  const correctedBytes = await objects.get(correctedRun!.artifacts[0]!.objectKey);
  const correctedOutput = BoundDocumentReviewOutput.parse(JSON.parse(Buffer.from(correctedBytes!).toString("utf8")));
  expect(correctedOutput).toMatchObject({
    status: "pending-review", reviewStandard: { standardVersion: "2" }, sources: { standard: locator(revised!) },
  });
  const incomplete = await upload("A reviewer must sign.\n\nSend to the queue.", "Incomplete parsed document");
  const partial = await submit(actor.userId, { ...request, document: locator(incomplete), standard: locator(revised!) });
  expect(partial.status).toBe(201);
  const partialId = (await partial.json()).asyncTaskId;
  expect(await tick()).toBe(1);
  const partialRun = await store.findForActor({ orgId, actorId: actor.userId, id: partialId });
  expect(partialRun).toMatchObject({ status: "failed", artifacts: [] });
  expect(partialRun?.failureStderr).toContain("S014_PARSE_INSUFFICIENT");
  const pendingRevocation = await submit(actor.userId, { ...request, standard: locator(revised!) });
  expect(pendingRevocation.status).toBe(201);
  const revokedId = (await pendingRevocation.json()).asyncTaskId;
  expect(await tick(async () => {
    await asApp(orgId, async client => {
      const result = await client.query(
        "DELETE FROM project_memberships WHERE org_id=$1 AND project_id=$2 AND user_id=$3",
        [orgId, projectId, actor.userId],
      );
      expect(result.rowCount).toBe(1);
    });
  })).toBe(1);
  const revoked = await store.findForActor({ orgId, actorId: actor.userId, id: revokedId });
  expect(revoked).toMatchObject({ status: "failed", failureCode: "DEPENDENCY_UNAVAILABLE", artifacts: [] });
  expect(await objects.get(`skill-trial-runs/${revokedId}/document-review-draft.json`)).toBeNull();
  expect((await submit(actor.userId, { ...request, standard: locator(revised!) })).status).toBe(404);
  expect({ sandboxCalls, modelCalls }).toEqual({ sandboxCalls: 7, modelCalls: 0 });

  if (process.env.WORK_STACK_R100_EVIDENCE) {
    await writeFile(process.env.WORK_STACK_R100_EVIDENCE, JSON.stringify({
      versionId, asyncTaskId, correctedId, staleId, methodDigest: method?.digest, output, correctedOutput, denied,
      sha256: createHash("sha256").update(bytes!).digest("hex"),
      correctedSha256: createHash("sha256").update(correctedBytes!).digest("hex"),
      stale: { status: stale?.status, code: stale?.failureCode, artifacts: stale?.artifacts },
      revoked: { trialRunId: revokedId, status: revoked?.status, code: revoked?.failureCode, artifacts: revoked?.artifacts },
      sandboxCalls, modelCalls,
    }, null, 2) + "\n");
  }
}, 90_000);
