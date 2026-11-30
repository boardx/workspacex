import { createHash, randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { VarianceAnalysisInput, VarianceAnalysisOutput } from "@repo/contracts/variance-analysis-candidate";
import { addOrgMember, addProjectMember, ensureDatabase, migrateOnce, resetOrgs, seedOrg } from "../support/db";
import { importWorkPack } from "../work-skill/support/catalog-fixture";
import { OBJECT_STORE, type ObjectStore } from "../../src/application/artifact/ports";
import { AGENT_RUN_STORE, type AgentRunStore, type ModelCallPort } from "../../src/application/agent-run/ports";
import { executeQueuedTrialRuns } from "../../src/application/skill/execute-trial-run";
import { SKILL_TRIAL_RUN_STORE, type SkillTrialRunStore } from "../../src/application/skill/trial-run-async-ports";
import { toOrgId } from "../../src/domain/org-id";
import { executeScript } from "../../../skill-sandbox/src/execute-script";

const orgId = toOrgId("loop-variance-" + randomUUID());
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
  const imported = await importWorkPack(base, `admin:${orgId}`, "work-variance-analysis", "0.1.0");
  expect(imported.versionIds).toHaveLength(1);
  [versionId] = imported.versionIds as [string];
}, 120_000);

afterAll(async () => {
  await app?.close();
  await resetOrgs(orgId);
});

it.each(["complete", "duplicate"])("executes exact S085 candidate (%s)", async (scenario) => {
  const objects = app.get<ObjectStore>(OBJECT_STORE);
  const first = { sku: "A", actual: { unitPriceMinor: 12, units: 8, evidenceRef: "actual-A" },
    baseline: { unitPriceMinor: 10, units: 10, evidenceRef: "budget-A" } };
  const input = VarianceAnalysisInput.parse({
    syntheticOnly: true, currency: "USD", period: "2026-10", baselineKind: "budget",
    rows: scenario === "duplicate" ? [first, first] : [
      first,
      { sku: "B", actual: { unitPriceMinor: 0, units: 4, evidenceRef: "actual-B" },
        baseline: { unitPriceMinor: 10, units: 0, evidenceRef: "budget-B" } },
      { sku: "C", actual: { unitPriceMinor: null, units: 2, evidenceRef: "actual-C" },
        baseline: { unitPriceMinor: 20, units: 1, evidenceRef: "budget-C" } },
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
  expect(loaded?.content).toContain("version: 0.1.0");
  const method = loaded?.package?.files.find(file => file.path === "scripts/bridge.cjs");
  expect(method).toBeDefined();

  const script = [
    "const fs = require('node:fs'), path = require('node:path');",
    "const method = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/bridge.cjs'));",
    `const result = method.bridge(${JSON.stringify(input)});`,
    "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'variance.json'), JSON.stringify(result));",
  ].join("\n");
  const model = { complete: async () => ({ text: "```run_script\n" + script + "\n```", tokens: 0 }) } as ModelCallPort;
  let called = 0;
  await executeQueuedTrialRuns({
    store, objects, runs, model, sandbox: { run: async call => {
      called++;
      expect(call.inputFiles?.find(file => file.name === "scripts/bridge.cjs")?.contentBase64).toBe(method?.contentBase64);
      return executeScript(call);
    } }, modelProvider: "controlled-test-generator", modelId: "synthetic-no-charge", log: () => undefined,
  }, { orgId });
  const reject = scenario === "duplicate";
  expect(called).toBe(reject ? 3 : 1);
  const saved = await store.findForActor({ orgId, actorId: actor.userId, id: asyncTaskId });
  if (reject) {
    expect(saved?.status).toBe("failed");
    expect(saved?.failureStderr).toContain("S085_DUPLICATE_SKU");
    expect(saved?.artifacts).toHaveLength(0);
    return;
  }
  expect(saved?.status, saved?.failureStderr ?? "").toBe("succeeded");
  expect(saved?.versionId).toBe(versionId);
  expect(saved?.artifacts).toHaveLength(1);
  const bytes = await objects.get(saved!.artifacts[0]!.objectKey);
  expect(bytes).toBeTruthy();
  const output = VarianceAnalysisOutput.parse(JSON.parse(Buffer.from(bytes!).toString("utf8")));
  expect(output).toEqual({
    scope: "price-volume-bridge-only", period: "2026-10", baselineKind: "budget", currency: "USD", requiresReview: true,
    rows: [
      { sku: "A", actualEvidence: "actual-A", baselineEvidence: "budget-A", status: "reconciled", actualMinor: 96,
        baselineMinor: 100, deltaMinor: -4, priceEffectMinor: 16, volumeEffectMinor: -20, unknownInputs: [] },
      { sku: "B", actualEvidence: "actual-B", baselineEvidence: "budget-B", status: "reconciled", actualMinor: 0,
        baselineMinor: 0, deltaMinor: 0, priceEffectMinor: -40, volumeEffectMinor: 40, unknownInputs: [] },
      { sku: "C", actualEvidence: "actual-C", baselineEvidence: "budget-C", status: "unknown", actualMinor: null,
        baselineMinor: 20, deltaMinor: null, priceEffectMinor: null, volumeEffectMinor: null,
        unknownInputs: ["actual.unitPriceMinor"] },
    ],
  });
  const read = (user: string) => fetch(`${base}/skill-trial-runs/${asyncTaskId}`, { headers: headers(user) });
  const persisted = await read(actor.userId);
  expect(persisted.status).toBe(200);
  const readback = await persisted.json();
  expect(await (await read(actor.userId)).json()).toEqual(readback);
  expect((await read("other")).status).toBe(404);

  if (process.env.WORK_STACK_S085_EVIDENCE) {
    await writeFile(process.env.WORK_STACK_S085_EVIDENCE + "-" + scenario + ".json", JSON.stringify({
      versionId, methodDigest: method?.digest, asyncTaskId, output, readback,
      sha256: createHash("sha256").update(bytes!).digest("hex"),
    }, null, 2) + "\n");
  }
}, 60_000);
