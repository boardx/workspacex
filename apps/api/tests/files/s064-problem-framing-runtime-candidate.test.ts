import { createHash, randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { ProblemFramingCandidateInput, ProblemFramingCandidateOutput } from "@repo/contracts/problem-framing-candidate";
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

const orgId = toOrgId("s064-framing-" + randomUUID());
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
  const imported = await importWorkPack(base, `admin:${orgId}`, "work-problem-framing", "0.1.0");
  expect(imported.versionIds).toHaveLength(1);
  [versionId] = imported.versionIds as [string];
}, 120_000);

afterAll(async () => {
  await app?.close();
  await resetOrgs(orgId);
});

it.each(["draft", "needs-choice", "too-broad"] as const)("executes exact S064 problem framing candidate (%s)", async (scenario) => {
  const objects = app.get<ObjectStore>(OBJECT_STORE);
  const input = ProblemFramingCandidateInput.parse({
    syntheticOnly: true,
    frameId: "expense-approvals",
    locale: "en-US",
    rawFeatureRequest: "Add a reminder button",
    featureTerms: ["reminder button"],
    impliedProblems: [
      "Requesters lose track of pending reviews",
      ...(scenario === "needs-choice" ? ["Reviewers overlook pending reviews"] : []),
    ],
    actor: { role: "department expense requesters", situation: "monthly close" },
    observedStruggles: ["Repeated status requests after submitting expenses"],
    inScope: ["Submitted expenses"],
    outOfScope: [
      { text: "Supplier invoices", reason: "Different approval path" },
      { text: "Declined expenses", reason: "Known final status" },
    ],
    outcomeSignals: ["fewer-status-requests"],
    falsifiers: scenario === "too-broad" ? [] : ["Requesters can identify the current reviewer without assistance"],
    alternativeFrames: [{ text: "Reviewers overlook work", discriminatingQuestion: "Have reviewers seen pending expenses?" }],
  });
  const file = await materializeArtifact({
    store: objects, repo: app.get<ArtifactRepository>(ARTIFACT_REPOSITORY), ids: { next: () => randomUUID() },
  }, { orgId, projectId, actorId: actor.userId, source: "upload",
    title: "Synthetic problem framing input", parts: { original: Buffer.from(JSON.stringify(input)) },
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
  expect(loaded?.content).toContain("version: 1.2.0");
  const method = loaded?.package?.files.find(file => file.path === "scripts/frame.cjs");
  expect(method).toBeDefined();

  const model = { complete: async () => { throw new Error("Unexpected model fallback"); } };
  let called = 0;
  await executeQueuedTrialRuns({
    store, objects, runs, model, syntheticTrialProject,
    projectSources: app.get<CurrentProjectSourceBytes>(PROJECT_SOURCE_BYTES), sandbox: { run: async call => {
      called++;
      expect(call.inputFiles?.find(file => file.name === "scripts/frame.cjs")?.contentBase64).toBe(method?.contentBase64);
      return executeScript(call);
    } }, modelProvider: "", modelId: "", log: () => undefined,
  }, { orgId });
  expect(called).toBe(1);
  const saved = await store.findForActor({ orgId, actorId: actor.userId, id: asyncTaskId });
  expect(saved?.status, saved?.failureStderr ?? "").toBe("succeeded");
  expect(saved?.versionId).toBe(versionId);
  expect(saved?.artifacts).toHaveLength(1);
  const bytes = await objects.get(saved!.artifacts[0]!.objectKey);
  expect(bytes).toBeTruthy();
  const output = ProblemFramingCandidateOutput.parse(JSON.parse(Buffer.from(bytes!).toString("utf8")));
  expect(output.status).toBe(scenario);
  expect(output.handoff).toEqual({});
  expect(output.struggle).toEqual([{ text: input.observedStruggles[0], grounding: { kind: "assumption" } }]);
  if (scenario === "needs-choice") {
    expect(output.statement).toBe("");
    expect(output.strippedSolution.impliedProblems).toEqual(input.impliedProblems);
  } else {
    expect(output.statement).toMatch(/^Hypothesis:/);
    expect(output.statement).not.toContain(input.featureTerms[0]);
  }
  const read = (user: string) => fetch(`${base}/skill-trial-runs/${asyncTaskId}`, { headers: headers(user) });
  const persisted = await read(actor.userId);
  expect(persisted.status).toBe(200);
  const readback = await persisted.json();
  expect(await (await read(actor.userId)).json()).toEqual(readback);
  expect((await read("other")).status).toBe(404);

  if (process.env.WORK_STACK_S064_FRAMING_EVIDENCE) {
    await writeFile(process.env.WORK_STACK_S064_FRAMING_EVIDENCE + "-" + scenario + ".json", JSON.stringify({
      versionId, methodDigest: method?.digest, asyncTaskId, output, readback,
      sha256: createHash("sha256").update(bytes!).digest("hex"),
    }, null, 2) + "\n");
  }
}, 60_000);
