import { createHash, randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { SyntheticDecisionScreenInput, SyntheticDecisionScreenOutput } from "@repo/contracts/decision-screen-candidate";
import { addOrgMember, addProjectMember, ensureDatabase, migrateOnce, resetOrgs, seedOrg } from "../support/db";
import { importWorkPack } from "../work-skill/support/catalog-fixture";
import { OBJECT_STORE, type ObjectStore } from "../../src/application/artifact/ports";
import { AGENT_RUN_STORE, type AgentRunStore, type ModelCallPort } from "../../src/application/agent-run/ports";
import { executeQueuedTrialRuns } from "../../src/application/skill/execute-trial-run";
import { SKILL_TRIAL_RUN_STORE, type SkillTrialRunStore } from "../../src/application/skill/trial-run-async-ports";
import { toOrgId } from "../../src/domain/org-id";
import { executeScript } from "../../../skill-sandbox/src/execute-script";

const orgId = toOrgId("r90-screen-" + randomUUID());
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
  const imported = await importWorkPack(base, `admin:${orgId}`, "work-decision-screen", "0.1.0");
  expect(imported.versionIds).toHaveLength(1);
  [versionId] = imported.versionIds as [string];
}, 120_000);

afterAll(async () => {
  await app?.close();
  await resetOrgs(orgId);
});

it.each(["screened", "missing", "currency-mismatch", "duplicate"])("executes exact S012 candidate (%s)", async (scenario) => {
  const objects = app.get<ObjectStore>(OBJECT_STORE);
  const input = SyntheticDecisionScreenInput.parse({
    syntheticOnly: true, mode: "evidence-backed", baselineOptionId: "baseline",
    budget: { constraintId: "budget", source: "input", currency: "CNY", maxMinorUnits: 200_000_000 },
    options: [
      { optionId: "baseline", estimate: { currency: "CNY", minorUnits: 120_000_000, claimRef: "claim-baseline" } },
      { optionId: scenario === "duplicate" ? "baseline" : "option-b",
        estimate: scenario === "missing" ? null : { currency: scenario === "currency-mismatch" ? "USD" : "CNY", minorUnits: 200_000_000, claimRef: "claim-b" } },
      { optionId: "option-c", estimate: { currency: "CNY", minorUnits: 260_000_000, claimRef: "claim-c" } },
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
  expect(loaded?.content).toContain("version: 2.0.0");
  const method = loaded?.package?.files.find(file => file.path === "scripts/screen.cjs");
  expect(method).toBeDefined();

  const script = [
    "const fs = require('node:fs'), path = require('node:path');",
    "const method = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/screen.cjs'));",
    `const result = method.screen(${JSON.stringify(input)});`,
    "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'budget-screen.json'), JSON.stringify(result));",
  ].join("\n");
  const model = { complete: async () => ({ text: "```run_script\n" + script + "\n```", tokens: 0 }) } as ModelCallPort;
  let called = 0;
  await executeQueuedTrialRuns({
    store, objects, runs, model, sandbox: { run: async call => {
      called++;
      expect(call.inputFiles?.find(file => file.name === "scripts/screen.cjs")?.contentBase64).toBe(method?.contentBase64);
      return executeScript(call);
    } }, modelProvider: "controlled-test-generator", modelId: "synthetic-no-charge", log: () => undefined,
  }, { orgId });
  expect(called).toBe(scenario === "duplicate" ? 3 : 1);
  const saved = await store.findForActor({ orgId, actorId: actor.userId, id: asyncTaskId });
  if (scenario === "duplicate") {
    expect(saved?.status).toBe("failed");
    expect(saved?.failureStderr).toContain("Expected unique option IDs");
    expect(saved?.artifacts).toHaveLength(0);
    return;
  }
  expect(saved?.status, saved?.failureStderr ?? "").toBe("succeeded");
  expect(saved?.versionId).toBe(versionId);
  expect(saved?.artifacts).toHaveLength(1);
  const bytes = await objects.get(saved!.artifacts[0]!.objectKey);
  expect(bytes).toBeTruthy();
  const output = SyntheticDecisionScreenOutput.parse(JSON.parse(Buffer.from(bytes!).toString("utf8")));
  expect(output.status).toBe(scenario === "screened" ? "provisional-pending-risk" : "needs-framing");
  expect(output.riskHandoff).toEqual({ pending: true });
  expect(output.screenedOut).toEqual([{
    optionId: "option-c", reason: "violates-constraint", constraintId: "budget",
    claimRef: "claim-c", minorUnits: 260_000_000,
  }]);
  expect(output.survivors).toEqual([
    { optionId: "baseline", constraintSatisfied: true, claimRef: "claim-baseline" },
    { optionId: "option-b", constraintSatisfied: scenario === "screened" ? true : "unknown",
      claimRef: scenario === "missing" ? null : "claim-b" },
  ]);
  expect(output.openQuestions).toEqual(scenario === "screened" ? [] : ["Provide a CNY cost estimate for option-b."]);
  const read = (user: string) => fetch(`${base}/skill-trial-runs/${asyncTaskId}`, { headers: headers(user) });
  const persisted = await read(actor.userId);
  expect(persisted.status).toBe(200);
  const readback = await persisted.json();
  expect(await (await read(actor.userId)).json()).toEqual(readback);
  expect((await read("other")).status).toBe(404);

  if (process.env.WORK_STACK_R90_EVIDENCE) {
    await writeFile(process.env.WORK_STACK_R90_EVIDENCE + "-" + scenario + ".json", JSON.stringify({
      versionId, methodDigest: method?.digest, asyncTaskId, output, readback,
      sha256: createHash("sha256").update(bytes!).digest("hex"),
    }, null, 2) + "\n");
  }
}, 60_000);
