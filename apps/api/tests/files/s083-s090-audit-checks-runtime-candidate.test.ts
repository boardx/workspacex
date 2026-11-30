import { createHash, randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { ModelSumAuditInput, ModelSumAuditOutput, ReconciliationCheckInput, ReconciliationCheckOutput } from "@repo/contracts/audit-checks-candidate";
import { addOrgMember, addProjectMember, ensureDatabase, migrateOnce, resetOrgs, seedOrg } from "../support/db";
import { importWorkPack } from "../work-skill/support/catalog-fixture";
import { OBJECT_STORE, type ObjectStore } from "../../src/application/artifact/ports";
import { AGENT_RUN_STORE, type AgentRunStore, type ModelCallPort } from "../../src/application/agent-run/ports";
import { executeQueuedTrialRuns } from "../../src/application/skill/execute-trial-run";
import { SKILL_TRIAL_RUN_STORE, type SkillTrialRunStore } from "../../src/application/skill/trial-run-async-ports";
import { toOrgId } from "../../src/domain/org-id";
import { executeScript } from "../../../skill-sandbox/src/execute-script";

const orgId = toOrgId("r101-audit-" + randomUUID());
const projectId = "p-" + orgId;
const actor = { orgId, projectId, userId: "member" };
const headers = (user: string) => ({ "content-type": "application/json", "x-kernel-test-principal": `${user}:${orgId}` });
let app: Awaited<ReturnType<typeof import("../../src/main")["createApp"]>>;
let base: string;
const versions = new Map<string, string>();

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
  const imported = await importWorkPack(base, `admin:${orgId}`, "work-audit-checks", "0.1.0");
  expect(imported.versionIds).toHaveLength(2);
  const runs = app.get<AgentRunStore>(AGENT_RUN_STORE);
  for (const skill of await runs.readPinnedSkills(orgId, imported.versionIds)) {
    versions.set(skill.stableName, skill.versionId);
  }
}, 120_000);

afterAll(async () => {
  await app?.close();
  await resetOrgs(orgId);
});

const ledger = [
  { key: "both", minorUnits: 20, evidenceRef: "ledger-1" },
  { key: "different", minorUnits: 10, evidenceRef: "ledger-2" },
  { key: "unknown", minorUnits: null, evidenceRef: "ledger-3" },
  { key: "only-ledger", minorUnits: 0, evidenceRef: "ledger-4" },
];
const statement = [
  { key: "both", minorUnits: 20, evidenceRef: "statement-1" },
  { key: "different", minorUnits: 7, evidenceRef: "statement-2" },
  { key: "unknown", minorUnits: 0, evidenceRef: "statement-3" },
  { key: "only-statement", minorUnits: 0, evidenceRef: "statement-4" },
];
const modelInputs = [{ cellId: "A", value: 7, evidenceRef: "source-A" }, { cellId: "B", value: 11, evidenceRef: "source-B" }];
const checks = [
  { cellId: "C", terms: ["A", "B"], reported: 18, evidenceRef: "formula-C" },
  { cellId: "D", terms: ["A", "B"], reported: 19, evidenceRef: "formula-D" },
  { cellId: "E", terms: ["A", "unknown"], reported: 7, evidenceRef: "formula-E" },
];

it.each([
  { name: "reconciliation", rejected: false },
  { name: "reconciliation", rejected: true },
  { name: "model-audit", rejected: false },
  { name: "model-audit", rejected: true },
])("runs $name (rejected: $rejected)", async ({ name, rejected }) => {
  const objects = app.get<ObjectStore>(OBJECT_STORE);
  const versionId = versions.get(name)!;
  expect(versionId).toBeDefined();
  const input = name === "reconciliation"
    ? ReconciliationCheckInput.parse({ syntheticOnly: true, currency: "CNY", statement,
        ledger: rejected ? [...ledger, ledger[0]] : ledger })
    : ModelSumAuditInput.parse({ syntheticOnly: true, inputs: modelInputs,
        checks: rejected ? [{ ...checks[0], terms: ["C"] }] : checks });
  const run = await fetch(`${base}/skill-versions/${versionId}/trial-run`, {
    method: "POST", headers: headers(actor.userId), body: JSON.stringify({ versionId, sampleInput: JSON.stringify(input) }),
  });
  expect(run.status, await run.clone().text()).toBe(201);
  const { asyncTaskId } = await run.json();
  const runs = app.get<AgentRunStore>(AGENT_RUN_STORE);
  const store = app.get<SkillTrialRunStore>(SKILL_TRIAL_RUN_STORE);
  const [loaded] = await runs.readPinnedSkills(orgId, [versionId]);
  expect(loaded?.content).toContain("version: 0.1.0");
  const method = loaded?.package?.files.find(file => file.path === "scripts/check.cjs");
  expect(method).toBeDefined();

  const script = [
    "const fs = require('node:fs'), path = require('node:path');",
    "const method = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/check.cjs'));",
    `const result = method.check(${JSON.stringify(input)});`,
    "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'review.json'), JSON.stringify(result));",
  ].join("\n");
  const model = { complete: async () => ({ text: "```run_script\n" + script + "\n```", tokens: 0 }) } as ModelCallPort;
  let called = 0;
  await executeQueuedTrialRuns({
    store, objects, runs, model, sandbox: { run: async call => {
      called++;
      expect(call.inputFiles?.find(file => file.name === "scripts/check.cjs")?.contentBase64).toBe(method?.contentBase64);
      return executeScript(call);
    } }, modelProvider: "controlled-test-generator", modelId: "synthetic-no-charge", log: () => undefined,
  }, { orgId });
  expect(called).toBe(rejected ? 3 : 1);
  const saved = await store.findForActor({ orgId, actorId: actor.userId, id: asyncTaskId });
  if (rejected) {
    expect(saved?.status).toBe("failed");
    const code = name === "reconciliation" ? "S083_DUPLICATE_KEY" : "S090_NESTED_FORMULA_UNSUPPORTED";
    expect(saved?.failureStderr).toContain(code);
    expect(saved?.artifacts).toHaveLength(0);
    return;
  }
  expect(saved?.status, saved?.failureStderr ?? "").toBe("succeeded");
  expect(saved?.versionId).toBe(versionId);
  expect(saved?.artifacts).toHaveLength(1);
  const bytes = await objects.get(saved!.artifacts[0]!.objectKey);
  expect(bytes).toBeTruthy();
  const raw = JSON.parse(Buffer.from(bytes!).toString("utf8"));
  const output = name === "reconciliation" ? ReconciliationCheckOutput.parse(raw) : ModelSumAuditOutput.parse(raw);
  if (output.scope === "exact-key-reconciliation") {
    expect(output.rows.map(row => [row.key, row.status, row.deltaMinorUnits])).toEqual([
      ["both", "matched", 0], ["different", "mismatch", 3], ["only-ledger", "missing-statement", null],
      ["only-statement", "missing-ledger", null], ["unknown", "unknown", null],
    ]);
    expect(output.rows[1]).toMatchObject({ ledgerEvidence: "ledger-2", statementEvidence: "statement-2" });
  } else {
    expect(output.checks.map(check => [check.status, check.expected, check.unknownTerms])).toEqual([
      ["match", 18, []], ["formula-mismatch", 18, []], ["unknown", null, ["unknown"]],
    ]);
    expect(output.checks[1]).toMatchObject({ formulaEvidence: "formula-D", inputEvidence: ["source-A", "source-B"] });
  }
  expect(output.requiresReview).toBe(true);
  const read = (user: string) => fetch(`${base}/skill-trial-runs/${asyncTaskId}`, { headers: headers(user) });
  const persisted = await read(actor.userId);
  expect(persisted.status).toBe(200);
  const readback = await persisted.json();
  expect(await (await read(actor.userId)).json()).toEqual(readback);
  expect((await read("other")).status).toBe(404);

  if (process.env.WORK_STACK_R101_EVIDENCE) {
    await writeFile(process.env.WORK_STACK_R101_EVIDENCE + "-" + name + ".json", JSON.stringify({
      versionId, methodDigest: method?.digest, asyncTaskId, output, readback,
      sha256: createHash("sha256").update(bytes!).digest("hex"),
    }, null, 2) + "\n");
  }
}, 60_000);
