import { createHash, randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { SyntheticPrioritizationInput, SyntheticPrioritizationOutput } from "@repo/contracts/prioritization-candidate";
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
import { SkillTrialRunController } from "../../src/interface/controllers/skill-trial-run.controller";
import type { SyntheticTrialProject } from "../../src/application/skill/synthetic-trial-project";

const orgId = toOrgId("r86-prioritization-" + randomUUID());
const projectId = "p-" + orgId;
const actor = { orgId, projectId, userId: "member" };
const syntheticTrialProject: SyntheticTrialProject = {
  resolveProject: async caller => caller.orgId === orgId && caller.userId === actor.userId ? projectId : null,
};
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
  Object.assign(app.get(SkillTrialRunController), { syntheticTrialProject });
  await app.listen(0, "127.0.0.1");
  base = await app.getUrl();
  const imported = await importWorkPack(base, `admin:${orgId}`, "work-prioritization", "0.1.0");
  expect(imported.versionIds).toHaveLength(1);
  [versionId] = imported.versionIds as [string];
}, 120_000);

afterAll(async () => {
  await app?.close();
  await resetOrgs(orgId);
});

it.each([false, true])("executes exact ICE candidate (duplicate IDs: %s)", async (duplicate) => {
  const objects = app.get<ObjectStore>(OBJECT_STORE);
  const estimate = (value: number) => ({ value, source: "estimate" });
  const input = SyntheticPrioritizationInput.parse({
    syntheticOnly: true,
    candidates: [
      { candidateId: "a", impact: estimate(5), confidence: estimate(8), ease: estimate(4) },
      { candidateId: duplicate ? "a" : "b", impact: { value: 5, source: "assumed" }, confidence: estimate(8), ease: estimate(4) },
      { candidateId: "unestimated", impact: estimate(5), confidence: estimate(8) },
    ],
  });
  const file = await materializeArtifact({
    store: objects, repo: app.get<ArtifactRepository>(ARTIFACT_REPOSITORY), ids: { next: () => randomUUID() },
  }, { orgId, projectId, actorId: actor.userId, source: "upload",
    title: "Synthetic prioritization input", parts: { original: Buffer.from(JSON.stringify(input)) },
  });
  const reference = { artifactId: file.artifactId, versionId: file.versionId, sha256: file.contentHash };
  const run = await fetch(`${base}/skill-versions/${versionId}/trial-run`, {
    method: "POST", headers: headers(actor.userId), body: JSON.stringify({ versionId, sampleInput: JSON.stringify(reference) }),
  });
  expect(run.status, await run.clone().text()).toBe(201);
  const { asyncTaskId } = await run.json();
  const runs = app.get<AgentRunStore>(AGENT_RUN_STORE);
  const store = app.get<SkillTrialRunStore>(SKILL_TRIAL_RUN_STORE);
  const [loaded] = await runs.readPinnedSkills(orgId, [versionId]);
  expect(loaded?.content).toContain("version: 1.0.1");
  const method = loaded?.package?.files.find(file => file.path === "scripts/rank.cjs");
  expect(method).toBeDefined();

  const model = { complete: async () => { throw new Error("Unexpected model fallback"); } };
  let called = 0;
  await executeQueuedTrialRuns({
    store, objects, runs, model, syntheticTrialProject,
    projectSources: app.get<CurrentProjectSourceBytes>(PROJECT_SOURCE_BYTES), sandbox: { run: async call => {
      called++;
      expect(call.inputFiles?.find(file => file.name === "scripts/rank.cjs")?.contentBase64).toBe(method?.contentBase64);
      return executeScript(call);
    } }, modelProvider: "", modelId: "", log: () => undefined,
  }, { orgId });
  expect(called).toBe(duplicate ? 3 : 1);
  const saved = await store.findForActor({ orgId, actorId: actor.userId, id: asyncTaskId });
  if (duplicate) {
    expect(saved?.status).toBe("failed");
    expect(saved?.failureStderr).toContain("Expected unique candidate IDs");
    expect(saved?.artifacts).toHaveLength(0);
    return;
  }
  expect(saved?.status, saved?.failureStderr ?? "").toBe("succeeded");
  expect(saved?.versionId).toBe(versionId);
  expect(saved?.artifacts).toHaveLength(1);
  const bytes = await objects.get(saved!.artifacts[0]!.objectKey);
  expect(bytes).toBeTruthy();
  const output = SyntheticPrioritizationOutput.parse(JSON.parse(Buffer.from(bytes!).toString("utf8")));
  expect(output).toEqual({
    status: "proposed", scope: "ice-scoring-only", unestimated: ["unestimated"],
    scores: [
      { candidateId: "a", confidenceUsed: 8, score: { value: 160, display: "band-only" } },
      { candidateId: "b", confidenceUsed: 3, score: { value: 60, display: "band-only" } },
    ],
  });
  const read = (user: string) => fetch(`${base}/skill-trial-runs/${asyncTaskId}`, { headers: headers(user) });
  const persisted = await read(actor.userId);
  expect(persisted.status).toBe(200);
  const readback = await persisted.json();
  expect(await (await read(actor.userId)).json()).toEqual(readback);
  expect((await read("other")).status).toBe(404);

  if (process.env.WORK_STACK_R86_EVIDENCE) {
    await writeFile(process.env.WORK_STACK_R86_EVIDENCE, JSON.stringify({
      versionId, methodDigest: method?.digest, asyncTaskId, output, readback,
      sha256: createHash("sha256").update(bytes!).digest("hex"),
    }, null, 2) + "\n");
  }
}, 60_000);
