import { createHash, randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { SupportReplyCandidateOutput } from "@repo/contracts/support-reply-candidate";
import { addOrgMember, addProjectMember, asApp, ensureDatabase, migrateOnce, resetOrgs, seedOrg } from "../support/db";
import { importWorkPack } from "../work-skill/support/catalog-fixture";
import { STANDARD_CONTEXT_SERVICE, type StandardContextService } from "../../src/application/agent-run/standard-context-tools";
import { AGENT_RUN_STORE, type AgentRunStore } from "../../src/application/agent-run/ports";
import { ARTIFACT_REPOSITORY, OBJECT_STORE, type ArtifactRepository, type ObjectStore } from "../../src/application/artifact/ports";
import { materializeArtifact } from "../../src/application/artifact/materialize-artifact";
import { executeQueuedTrialRuns } from "../../src/application/skill/execute-trial-run";
import { PROJECT_SOURCE_BYTES } from "../../src/application/skill/prepare-evidence-review-trial";
import { SKILL_TRIAL_RUN_STORE, type SkillTrialRunStore } from "../../src/application/skill/trial-run-async-ports";
import type { CurrentProjectSourceBytes } from "../../src/application/work-content/project-source-reader";
import { toOrgId } from "../../src/domain/org-id";
import { executeScript } from "../../../skill-sandbox/src/execute-script";

const orgId = toOrgId("r82-support-" + randomUUID());
const projectId = "p-" + orgId;
const headers = (user: string) => ({ "content-type": "application/json", "x-kernel-test-principal": `${user}:${orgId}` });
let app: Awaited<ReturnType<typeof import("../../src/main")["createApp"]>>;
let base: string;
let versionId: string;

beforeAll(async () => {
  await ensureDatabase();
  await migrateOnce();
  await seedOrg({ orgId, projectId });
  for (const user of ["member", "outsider"]) await addOrgMember(orgId, user, "consultant", null);
  await addOrgMember(orgId, "admin", "admin", null);
  await addProjectMember(orgId, projectId, "member", "member", null);
  Object.assign(process.env, {
    KERNEL_ALLOW_TEST_PRINCIPAL: "1", KERNEL_QUIET: "1", KERNEL_AGENT_RUN_AUTOSTART: "0",
    KERNEL_SKILL_TRIALRUN_AUTOSTART: "0", SKILL_STARTER_PACK_ROOT: resolve("../../skills/starter-packs"),
  });
  app = await (await import("../../src/main")).createApp();
  await app.listen(0, "127.0.0.1");
  base = await app.getUrl();
  const imported = await importWorkPack(base, `admin:${orgId}`, "work-support-reply", "0.1.0");
  expect(imported.versionIds).toHaveLength(1);
  [versionId] = imported.versionIds as [string];
}, 120_000);

afterAll(async () => {
  await app?.close();
  await resetOrgs(orgId);
});

it("executes and saves an unsent S188 draft for two verified questions", async () => {
  const objects = app.get<ObjectStore>(OBJECT_STORE);
  const files = { store: objects, repo: app.get<ArtifactRepository>(ARTIFACT_REPOSITORY), ids: { next: () => randomUUID() } };
  const first = "How do I configure the synthetic workspace?";
  const second = "When is the synthetic issue fixed? Internal label CASE-1234.";
  const file = await materializeArtifact(files, {
    orgId, projectId, actorId: "member", source: "upload", title: "Synthetic support request",
    parts: { original: Buffer.from(first + "\n" + second) },
  });
  const body = {
    compatibility: "S188-synthetic-reply-v1", syntheticOnly: true, projectId,
    source: { versionId: file.versionId, sha256: file.contentHash },
    asks: [
      { askId: "setup", kind: "product-steps", quote: first, start: 0, end: Buffer.byteLength(first) },
      { askId: "status", kind: "resolution-status", quote: second, start: Buffer.byteLength(first + "\n"), end: Buffer.byteLength(first + "\n" + second) },
    ],
  };
  const submit = (user: string, input: unknown = body) => fetch(`${base}/skill-versions/${versionId}/trial-run`, {
    method: "POST", headers: headers(user), body: JSON.stringify({ versionId, sampleInput: JSON.stringify(input) }),
  });
  const denied = {
    outsider: (await submit("outsider")).status,
    mismatchedQuote: (await submit("member", { ...body, asks: [{ ...body.asks[0], quote: "Different words" }] })).status,
    wrongProject: (await submit("member", { ...body, projectId: "another-project" })).status,
  };
  expect(Object.values(denied)).toEqual([404, 404, 404]);
  const accepted = await submit("member");
  expect(accepted.status, await accepted.clone().text()).toBe(201);
  const { asyncTaskId } = await accepted.json();
  const runs = app.get<AgentRunStore>(AGENT_RUN_STORE);
  const store = app.get<SkillTrialRunStore>(SKILL_TRIAL_RUN_STORE);
  const [skill] = await runs.readPinnedSkills(orgId, [versionId]);
  expect(skill?.content).toContain("version: 1.0.1");
  const packaged = skill?.package?.files.find(item => item.path === "scripts/draft.cjs");
  expect(packaged).toBeDefined();
  let calls = 0;
  const tick = () => executeQueuedTrialRuns({
    store, objects, runs, projectSources: app.get<CurrentProjectSourceBytes>(PROJECT_SOURCE_BYTES),
    model: { complete: async () => { throw new Error("S188 candidate must not use a model"); } },
    sandbox: { run: async call => {
      calls++;
      expect(call.inputFiles?.find(item => item.name === "scripts/draft.cjs")?.contentBase64).toBe(packaged?.contentBase64);
      return executeScript(call);
    } }, modelProvider: "unused", modelId: "", log: () => undefined,
  }, { orgId });
  await tick();
  expect(calls).toBe(1);
  const row = await store.findForActor({ orgId, actorId: "member", id: asyncTaskId });
  expect(row?.status, row?.failureStderr ?? "").toBe("succeeded");
  expect(row?.artifacts).toHaveLength(1);
  const bytes = await objects.get(row!.artifacts[0]!.objectKey);
  const draft = SupportReplyCandidateOutput.parse(JSON.parse(Buffer.from(bytes!).toString("utf8")));
  expect(draft.source).toEqual(body.source);
  expect(draft.asks.map(ask => ask.askId)).toEqual(["setup", "status"]);
  expect(draft.body).toContain("verified setup steps");
  expect(draft.body).toContain("current status from the resolution record");
  expect(draft.body).not.toMatch(/[0-9]|CASE-|approved public guide/);
  const read = (user: string) => fetch(`${base}/skill-trial-runs/${asyncTaskId}`, { headers: headers(user) });
  const readback = await read("member");
  expect(readback.status).toBe(200);
  const saved = await readback.json();
  expect(await (await read("member")).json()).toEqual(saved);
  expect((await read("outsider")).status).toBe(404);

  const service = app.get<StandardContextService>(STANDARD_CONTEXT_SERVICE);
  const actor = { orgId, userId: "member", projectId, threadId: "fixture-private-thread" };
  const locator = { trialRunId: asyncTaskId, versionId, expectedSha256: createHash("sha256").update(bytes!).digest("hex") };
  const current = await service.supportDraft(actor, locator, true);
  expect(current).toMatchObject({ status: "read", draft });
  expect(await service.supportDraft({ ...actor, userId: "outsider" }, locator, true)).toEqual({ status: "unavailable" });
  expect(await service.supportDraft({ ...actor, projectId: "other-project" }, locator, true)).toEqual({ status: "unavailable" });
  expect(await service.supportDraft(actor, locator, false)).toEqual({ status: "unavailable" });
  expect(await service.supportDraft(actor, { ...locator, expectedSha256: "0".repeat(64) }, true)).toEqual({ status: "unavailable" });

  await asApp(orgId, client => client.query(
    "DELETE FROM project_memberships WHERE org_id=$1 AND project_id=$2 AND user_id=$3",
    [orgId, projectId, actor.userId],
  ));
  const revoked = await service.supportDraft(actor, locator, true);
  expect(revoked).toEqual({ status: "unavailable" });
  expect((await submit(actor.userId)).status).toBe(404);
  const historicalAfterRevocation = (await read(actor.userId)).status;
  expect(historicalAfterRevocation).toBe(200);
  await addProjectMember(orgId, projectId, actor.userId, "member", null);
  expect(await service.supportDraft(actor, locator, true)).toEqual(current);

  const pending = await submit("member");
  expect(pending.status).toBe(201);
  const staleId = (await pending.json()).asyncTaskId;
  await materializeArtifact(files, {
    orgId, projectId, actorId: "member", source: "upload", artifactId: file.artifactId,
    title: "Synthetic support request", parts: { original: Buffer.from("New synthetic request") },
  });
  expect((await submit("member")).status).toBe(404);
  await tick();
  expect(calls).toBe(1);
  const stale = await store.findForActor({ orgId, actorId: "member", id: staleId });
  expect(stale).toMatchObject({ status: "failed", artifacts: [] });
  const staleRead = await service.supportDraft(actor, locator, true);
  expect(staleRead).toEqual({ status: "unavailable" });
  expect((await read("member")).status).toBe(200);
  if (process.env.WORK_STACK_R84_EVIDENCE) {
    await writeFile(process.env.WORK_STACK_R84_EVIDENCE, JSON.stringify({
      versionId, asyncTaskId, scriptDigest: packaged?.digest, sha256: createHash("sha256").update(bytes!).digest("hex"),
      draft, denied, readback: saved, current, staleRead, revoked, historicalAfterRevocation, stale: { status: stale?.status, artifacts: stale?.artifacts }, sandboxCalls: calls,
    }, null, 2) + "\n");
  }
}, 60_000);
