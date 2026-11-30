import { createHash, randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { SprintCapacityCandidateInput, SprintCapacityCandidateOutput } from "@repo/contracts/sprint-capacity-candidate";
import { addOrgMember, addProjectMember, ensureDatabase, migrateOnce, resetOrgs, seedOrg } from "../support/db";
import { importWorkPack } from "../work-skill/support/catalog-fixture";
import { OBJECT_STORE, type ObjectStore } from "../../src/application/artifact/ports";
import { AGENT_RUN_STORE, type AgentRunStore, type ModelCallPort } from "../../src/application/agent-run/ports";
import { executeQueuedTrialRuns } from "../../src/application/skill/execute-trial-run";
import { SKILL_TRIAL_RUN_STORE, type SkillTrialRunStore } from "../../src/application/skill/trial-run-async-ports";
import { toOrgId } from "../../src/domain/org-id";
import { executeScript } from "../../../skill-sandbox/src/execute-script";

const orgId = toOrgId("s070-capacity-" + randomUUID());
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
  const imported = await importWorkPack(base, `admin:${orgId}`, "work-sprint-capacity", "0.1.0");
  expect(imported.versionIds).toHaveLength(1);
  [versionId] = imported.versionIds as [string];
}, 120_000);

afterAll(async () => {
  await app?.close();
  await resetOrgs(orgId);
});

it.each(["base", "part-time", "missing-calendar"] as const)("executes exact S070 sprint capacity candidate (%s)", async scenario => {
  const objects = app.get<ObjectStore>(OBJECT_STORE);
  const input = SprintCapacityCandidateInput.parse({
    syntheticOnly: true,
    market: scenario === "missing-calendar" ? "CN" : "US",
    startDate: "2026-06-01",
    endDate: "2026-06-05",
    ceremonyHours: 3,
    loadCeiling: 0.85,
    members: [{
      principalId: "synthetic-member",
      allocation: scenario === "part-time" ? 0.5 : 1,
      ptoDates: ["2026-06-02"],
      onCallDates: ["2026-06-02", "2026-06-03"],
      recurringMeetingHoursPerWeek: 5,
    }],
    mustItems: [
      { candidateId: "known-estimate", estimateSource: "team" },
      { candidateId: "needs-team-estimate", estimateSource: "skill-proposed" },
    ],
  });
  const run = await fetch(`${base}/skill-versions/${versionId}/trial-run`, {
    method: "POST", headers: headers(actor.userId), body: JSON.stringify({ versionId, sampleInput: JSON.stringify(input) }),
  });
  expect(run.status, await run.clone().text()).toBe(201);
  const { asyncTaskId } = await run.json();
  const runs = app.get<AgentRunStore>(AGENT_RUN_STORE);
  const store = app.get<SkillTrialRunStore>(SKILL_TRIAL_RUN_STORE);
  const [loaded] = await runs.readPinnedSkills(orgId, [versionId]);
  expect(loaded?.content).toContain("version: 1.0.1");
  const method = loaded?.package?.files.find(file => file.path === "scripts/capacity.cjs");
  expect(method).toBeDefined();

  const script = [
    "const fs = require('node:fs'), path = require('node:path');",
    "const method = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/capacity.cjs'));",
    `const result = method.preflight(${JSON.stringify(input)});`,
    "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'sprint-capacity.json'), JSON.stringify(result));",
  ].join("\n");
  const model = { complete: async () => ({ text: "```run_script\n" + script + "\n```", tokens: 0 }) } as ModelCallPort;
  let called = 0;
  await executeQueuedTrialRuns({
    store, objects, runs, model, sandbox: { run: async call => {
      called++;
      expect(call.inputFiles?.find(file => file.name === "scripts/capacity.cjs")?.contentBase64).toBe(method?.contentBase64);
      return executeScript(call);
    } }, modelProvider: "controlled-test-generator", modelId: "synthetic-no-charge", log: () => undefined,
  }, { orgId });
  const rejected = scenario === "missing-calendar";
  expect(called).toBe(rejected ? 3 : 1);
  const saved = await store.findForActor({ orgId, actorId: actor.userId, id: asyncTaskId });
  const read = (user: string) => fetch(`${base}/skill-trial-runs/${asyncTaskId}`, { headers: headers(user) });
  const persisted = await read(actor.userId);
  expect(persisted.status).toBe(200);
  const readback = await persisted.json();
  expect(await (await read(actor.userId)).json()).toEqual(readback);
  const otherStatus = (await read("other")).status;
  expect(otherStatus).toBe(404);
  const evidence = process.env.WORK_STACK_S070_CAPACITY_EVIDENCE;
  if (rejected) {
    expect(saved?.status).toBe("failed");
    expect(saved?.failureStderr).toContain("CALENDAR_UNRESOLVED");
    expect(saved?.artifacts).toHaveLength(0);
    if (evidence) await writeFile(`${evidence}-${scenario}.json`, JSON.stringify({
      versionId, methodDigest: method?.digest, asyncTaskId, status: saved?.status,
      artifactCount: saved?.artifacts.length, failureStderr: saved?.failureStderr, otherStatus, readback,
    }, null, 2) + "\n");
    return;
  }
  expect(saved?.status, saved?.failureStderr ?? "").toBe("succeeded");
  expect(saved?.versionId).toBe(versionId);
  expect(saved?.artifacts).toHaveLength(1);
  const bytes = await objects.get(saved!.artifacts[0]!.objectKey);
  expect(bytes).toBeTruthy();
  const output = SprintCapacityCandidateOutput.parse(JSON.parse(Buffer.from(bytes!).toString("utf8")));
  const capacity = scenario === "part-time" ? 1.25 : 2.5;
  expect(output.capacity).toMatchObject({
    basis: "cold-start", unit: "person-days", capacity, loadCeiling: 0.6, committedLoadLimit: capacity * 0.6,
  });
  expect(output.needsEstimate).toEqual(["needs-team-estimate"]);
  expect(output.assumptions).toContain("undeclared-us-holidays-not-deducted");

  if (process.env.WORK_STACK_S070_CAPACITY_EVIDENCE) {
    await writeFile(process.env.WORK_STACK_S070_CAPACITY_EVIDENCE + "-" + scenario + ".json", JSON.stringify({
      versionId, methodDigest: method?.digest, asyncTaskId, output, readback, otherStatus,
      sha256: createHash("sha256").update(bytes!).digest("hex"),
    }, null, 2) + "\n");
  }
}, 60_000);
