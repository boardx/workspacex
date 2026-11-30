import { TaskGatesSourceOutput } from "@repo/contracts/task-gates-source-candidate";
import { createHash, randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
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


const orgId = toOrgId("r96-tasks-" + randomUUID());
const projectId = "p-" + orgId;
const actor = { orgId, projectId, userId: "member" };
const headers = (user: string) => ({ "content-type": "application/json", "x-kernel-test-principal": `${user}:${orgId}` });
let app: Awaited<ReturnType<typeof import("../../src/main")["createApp"]>>;
let base: string;
let versionId: string;
let notesVersionId: string;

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
  const notes = await importWorkPack(base, `admin:${orgId}`, "work-meeting-notes", "0.2.0");
  [notesVersionId] = notes.versionIds as [string];
  const imported = await importWorkPack(base, `admin:${orgId}`, "work-task-gates", "0.2.0");
  expect(imported.versionIds).toHaveLength(1);
  [versionId] = imported.versionIds as [string];
}, 120_000);

afterAll(async () => {
  await app?.close();
  await resetOrgs(orgId);
});



it("hands off a version-bound notes draft without proposing superseded commitments", async () => {
  const objects = app.get<ObjectStore>(OBJECT_STORE);
  const runs = app.get<AgentRunStore>(AGENT_RUN_STORE);
  const store = app.get<SkillTrialRunStore>(SKILL_TRIAL_RUN_STORE);
  const files = { store: objects, repo: app.get<ArtifactRepository>(ARTIFACT_REPOSITORY), ids: { next: () => randomUUID() } };
  const upload = (lines: string[], artifactId?: string) => materializeArtifact(files, {
    orgId, projectId, actorId: actor.userId, source: "upload", artifactId, title: "Synthetic meeting corrections",
    parts: { original: Buffer.from(lines.join("\n")) },
  });
  const lines = [
    "PROPOSAL D1 | Discuss the old pilot scope.",
    "COMMIT D1 | I will prepare the old scope.",
    "REPLACE D1 WITH D2 | Discuss the replacement scope.",
    "COMMIT D2 | I will prepare the replacement scope.",
    "CONDITIONAL D3 IF inventory sign-off | Prepare staging.",
    "COMMIT D3 | I will prepare the staging area.",
    "PROPOSAL D4 | Discuss another option.",
    "COMMIT D4 | I will outline another option.",
  ];
  const notes = await upload(lines);
  const submit = (version: string, input: unknown, user = actor.userId) => fetch(`${base}/skill-versions/${version}/trial-run`, {
    method: "POST", headers: headers(user), body: JSON.stringify({ versionId: version, sampleInput: JSON.stringify(input) }),
  });
  let sandboxCalls = 0;
  let modelCalls = 0;
  const tick = (afterSandbox?: () => Promise<unknown>) => executeQueuedTrialRuns({
    store, objects, runs, projectSources: app.get<CurrentProjectSourceBytes>(PROJECT_SOURCE_BYTES),
    model: { complete: async () => { modelCalls++; throw new Error("Unexpected model call"); } },
    sandbox: { run: async call => {
      sandboxCalls++;
      const result = await executeScript(call);
      await afterSandbox?.();
      return result;
    } }, modelProvider: "unused", modelId: "", log: () => undefined,
  }, { orgId });
  const queue = async (version: string, input: unknown) => {
    const response = await submit(version, input);
    expect(response.status, await response.clone().text()).toBe(201);
    return (await response.json()).asyncTaskId as string;
  };
  const saved = (id: string) => store.findForActor({ orgId, actorId: actor.userId, id });
  const bytesOf = async (id: string, artifactName: string) => {
    const row = await saved(id);
    expect(row, row?.failureStderr ?? "").toMatchObject({ status: "succeeded", artifacts: [{ name: artifactName }] });
    const bytes = await objects.get(row!.artifacts[0]!.objectKey);
    expect(bytes).not.toBeNull();
    return bytes!;
  };
  const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
  const source = { versionId: notes.versionId, sha256: notes.contentHash };
  const notesId = await queue(notesVersionId, { compatibility: "S006-project-notes-v1", projectId, source });
  expect(await tick()).toBe(1);
  const meetingReceipt = {
    trialRunId: notesId, versionId: notesVersionId,
    expectedSha256: sha(await bytesOf(notesId, "meeting-notes-draft.json")),
  };
  const request = { compatibility: "S017-s006-draft-v1", projectId, meetingReceipt };
  const denied = {
    outsider: (await submit(versionId, request, "other")).status,
    wrongVersion: (await submit(versionId, { ...request, meetingReceipt: { ...meetingReceipt, versionId } })).status,
    wrongDigest: (await submit(versionId, { ...request, meetingReceipt: { ...meetingReceipt, expectedSha256: "0".repeat(64) } })).status,
  };
  expect(Object.values(denied)).toEqual([404, 404, 404]);

  const trialId = await queue(versionId, request);
  expect(await tick()).toBe(1);
  const bytes = await bytesOf(trialId, "task-gates-draft.json");
  const output = TaskGatesSourceOutput.parse(JSON.parse(Buffer.from(bytes).toString("utf8")));
  expect(output).toMatchObject({
    source: { ...source, projectId, artifactId: notes.artifactId }, meetingReceipt,
    status: "pending-human-review",
    candidates: [
      { candidateId: "C4", decisionGate: "clear", requiresConfirmation: true, evidence: { id: "L4", quote: lines[3] } },
      { candidateId: "C6", decisionGate: "awaiting-condition", requiresConfirmation: true, evidence: { id: "L6", quote: lines[5] } },
      { candidateId: "C8", decisionGate: "awaiting-decision", requiresConfirmation: true, evidence: { id: "L8", quote: lines[7] } },
    ],
    excluded: [{ candidateId: "C2", reason: "decision-superseded", supersededBy: "D2", evidence: { id: "L2", quote: lines[1] } }],
  });
  const read = (user: string) => fetch(`${base}/skill-trial-runs/${trialId}`, { headers: headers(user) });
  const readable = await read(actor.userId);
  expect(readable.status).toBe(200);
  const readback = await readable.json();
  expect(await (await read(actor.userId)).json()).toEqual(readback);
  expect((await read("other")).status).toBe(404);

  const staleId = await queue(versionId, request);
  expect(await tick(() => upload([lines[0]!], notes.artifactId))).toBe(1);
  const stale = await saved(staleId);
  expect(stale).toMatchObject({ status: "failed", failureCode: "DEPENDENCY_UNAVAILABLE", artifacts: [] });
  expect(await objects.get(`skill-trial-runs/${staleId}/task-gates-draft.json`)).toBeNull();
  expect((await submit(versionId, request)).status).toBe(404);
  expect({ sandboxCalls, modelCalls }).toEqual({ sandboxCalls: 3, modelCalls: 0 });

  if (process.env.WORK_STACK_R96_EVIDENCE) {
    await writeFile(process.env.WORK_STACK_R96_EVIDENCE, JSON.stringify({
      versionId, notesVersionId, trialId, staleId, sha256: sha(bytes), output, denied,
      stale: { status: stale?.status, code: stale?.failureCode, artifacts: stale?.artifacts },
      sandboxCalls, modelCalls,
    }, null, 2) + "\n");
  }
}, 90_000);
