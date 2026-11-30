import { createHash, randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { SyntheticProcessMapInput, BoundProcessMapOutput } from "@repo/contracts/process-map-candidate";
import { addOrgMember, addProjectMember, ensureDatabase, migrateOnce, resetOrgs, seedOrg } from "../support/db";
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


const orgId = toOrgId("r88-map-" + randomUUID());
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
  const imported = await importWorkPack(base, `admin:${orgId}`, "work-process-map", "0.2.0");
  expect(imported.versionIds).toHaveLength(1);
  [versionId] = imported.versionIds as [string];
}, 120_000);

afterAll(async () => {
  await app?.close();
  await resetOrgs(orgId);
});


it("maps only the authorized current log and discards a draft if the log changes during execution", async () => {
  const objects = app.get<ObjectStore>(OBJECT_STORE);
  const runs = app.get<AgentRunStore>(AGENT_RUN_STORE);
  const store = app.get<SkillTrialRunStore>(SKILL_TRIAL_RUN_STORE);
  const files = { store: objects, repo: app.get<ArtifactRepository>(ARTIFACT_REPOSITORY), ids: { next: () => randomUUID() } };
  const log = SyntheticProcessMapInput.parse({
    syntheticOnly: true, processKey: "packing", handoff: { fromLane: "intake", toLane: "packing" },
    observations: [10, 20, 45].map((delay, index) => ({
      evidenceId: `event-${index}`, queuedAtMs: 100, startedAtMs: 100 + delay,
    })),
  });
  const upload = (input: typeof log, artifactId?: string) => materializeArtifact(files, {
    orgId, projectId, actorId: actor.userId, source: "upload", artifactId,
    title: "Synthetic project log", parts: { original: Buffer.from(JSON.stringify(input)) },
  });
  const file = await upload(log);
  const request = {
    compatibility: "S018-project-log-v1", projectId,
    source: { versionId: file.versionId, sha256: file.contentHash },
  };
  const submit = (user: string, input: unknown = request) => fetch(`${base}/skill-versions/${versionId}/trial-run`, {
    method: "POST", headers: headers(user), body: JSON.stringify({ versionId, sampleInput: JSON.stringify(input) }),
  });
  const denied = {
    outsider: (await submit("other")).status,
    digest: (await submit(actor.userId, { ...request, source: { ...request.source, sha256: "0".repeat(64) } })).status,
    callerEvents: (await submit(actor.userId, { ...request, observations: [] })).status,
  };
  expect(denied).toEqual({ outsider: 404, digest: 404, callerEvents: 404 });
  const accepted = await submit(actor.userId);
  expect(accepted.status, await accepted.clone().text()).toBe(201);
  const { asyncTaskId } = await accepted.json();
  const [skill] = await runs.readPinnedSkills(orgId, [versionId]);
  expect(skill?.content).toContain("version: 3.0.0");
  const method = skill?.package?.files.find(item => item.path === "scripts/measure.cjs");
  expect(method).toBeDefined();

  let sandboxCalls = 0;
  let modelCalls = 0;
  const tick = (afterSandbox?: () => Promise<unknown>) => executeQueuedTrialRuns({
    store, objects, runs, projectSources: app.get<CurrentProjectSourceBytes>(PROJECT_SOURCE_BYTES),
    model: { complete: async () => { modelCalls++; throw new Error("Unexpected model call"); } },
    sandbox: { run: async call => {
      sandboxCalls++;
      expect(call.inputFiles?.find(item => item.name === "scripts/measure.cjs")?.contentBase64).toBe(method!.contentBase64);
      const result = await executeScript(call);
      await afterSandbox?.();
      return result;
    } }, modelProvider: "unused", modelId: "", log: () => undefined,
  }, { orgId });

  expect(await tick()).toBe(1);
  const saved = await store.findForActor({ orgId, actorId: actor.userId, id: asyncTaskId });
  expect(saved).toMatchObject({ status: "succeeded", versionId, artifacts: [{ name: "process-map-draft.json" }] });
  const bytes = await objects.get(saved!.artifacts[0]!.objectKey);
  expect(bytes).toBeTruthy();
  const output = BoundProcessMapOutput.parse(JSON.parse(Buffer.from(bytes!).toString("utf8")));
  expect(output).toMatchObject({
    status: "draft-unconfirmed", source: { artifactId: file.artifactId, ...request.source },
    nodes: [{ kind: "handoff", lane: "intake" }, { kind: "wait", lane: "packing" }, { kind: "activity", lane: "packing" }],
    edges: [{ from: "queue-entry", to: "queue-wait", kind: "handoff" }, { from: "queue-wait", to: "next-step", kind: "sequence" }],
    wait: { timing: { basis: "measured", p50Ms: 20, p90Ms: 45, sampleCount: 3, evidenceIds: ["event-0", "event-1", "event-2"] } },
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
  expect(await tick(async () => { revised = await upload({ ...log, observations: [] }, file.artifactId); })).toBe(1);
  expect(revised?.versionId).not.toBe(file.versionId);
  const stale = await store.findForActor({ orgId, actorId: actor.userId, id: staleId });
  expect(stale).toMatchObject({ status: "failed", failureCode: "DEPENDENCY_UNAVAILABLE", artifacts: [] });
  expect(await objects.get(`skill-trial-runs/${staleId}/process-map-draft.json`)).toBeNull();
  expect((await submit(actor.userId)).status).toBe(404);

  const missing = await submit(actor.userId, {
    ...request, source: { versionId: revised!.versionId, sha256: revised!.contentHash },
  });
  expect(missing.status).toBe(201);
  const missingId = (await missing.json()).asyncTaskId;
  expect(await tick()).toBe(1);
  const missingRun = await store.findForActor({ orgId, actorId: actor.userId, id: missingId });
  expect(missingRun?.status).toBe("succeeded");
  const missingBytes = await objects.get(missingRun!.artifacts[0]!.objectKey);
  const missingOutput = BoundProcessMapOutput.parse(JSON.parse(Buffer.from(missingBytes!).toString("utf8")));
  expect(missingOutput.wait.timing).toEqual({ basis: "unknown" });
  expect(missingOutput.openQuestions).toEqual(["Collect paired queue-entry and next-step start timestamps."]);
  expect({ sandboxCalls, modelCalls }).toEqual({ sandboxCalls: 3, modelCalls: 0 });

  if (process.env.WORK_STACK_R88_EVIDENCE) {
    await writeFile(process.env.WORK_STACK_R88_EVIDENCE, JSON.stringify({
      versionId, asyncTaskId, missingId, staleId, methodDigest: method?.digest, output, missingOutput, denied,
      sha256: createHash("sha256").update(bytes!).digest("hex"),
      missingSha256: createHash("sha256").update(missingBytes!).digest("hex"),
      stale: { status: stale?.status, code: stale?.failureCode, artifacts: stale?.artifacts },
      sandboxCalls, modelCalls,
    }, null, 2) + "\n");
  }
}, 90_000);
