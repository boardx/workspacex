import { createHash, randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { BrandTerminologyInput, BrandTerminologyOutput } from "@repo/contracts/brand-terminology-candidate";
import { addOrgMember, addProjectMember, ensureDatabase, migrateOnce, resetOrgs, seedOrg } from "../support/db";
import { importWorkPack } from "../work-skill/support/catalog-fixture";
import { OBJECT_STORE, type ObjectStore } from "../../src/application/artifact/ports";
import { AGENT_RUN_STORE, type AgentRunStore, type ModelCallPort } from "../../src/application/agent-run/ports";
import { executeQueuedTrialRuns } from "../../src/application/skill/execute-trial-run";
import { SKILL_TRIAL_RUN_STORE, type SkillTrialRunStore } from "../../src/application/skill/trial-run-async-ports";
import { toOrgId } from "../../src/domain/org-id";
import { executeScript } from "../../../skill-sandbox/src/execute-script";

const orgId = toOrgId("loop-brand-" + randomUUID());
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
  const imported = await importWorkPack(base, `admin:${orgId}`, "work-brand-terminology", "0.1.0");
  expect(imported.versionIds).toHaveLength(1);
  [versionId] = imported.versionIds as [string];
}, 120_000);

afterAll(async () => {
  await app?.close();
  await resetOrgs(orgId);
});

it.each(["aligned", "revision", "channel-mismatch", "digest-mismatch", "conflicting-rules"])("executes exact S045 candidate (%s)", async (scenario) => {
  const objects = app.get<ObjectStore>(OBJECT_STORE);
  const text = scenario === "revision"
    ? "Welcome to SUPERTOOL. WorkspaceX-pro has an offer."
    : "Welcome to WorkspaceX.";
  const rules = [
    { ruleId: "product-name", token: "WorkspaceX", kind: "required" },
    { ruleId: "legacy-name", token: "SuperTool", kind: "avoid" },
    ...(scenario === "conflicting-rules"
      ? [{ ruleId: "conflict", token: "workspacex", kind: "avoid" }] : []),
  ];
  const input = BrandTerminologyInput.parse({
    syntheticOnly: true, locale: "en-US", channel: "landing-page", artifactVersionId: "copy-v1", text,
    contentSha256: scenario === "digest-mismatch" ? "0".repeat(64)
      : createHash("sha256").update(text, "utf8").digest("hex"),
    styleguide: { styleguideVersion: "guide-v2",
      channel: scenario === "channel-mismatch" ? "in-app" : "landing-page", rules },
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
  const method = loaded?.package?.files.find(file => file.path === "scripts/review.cjs");
  expect(method).toBeDefined();

  const script = [
    "const fs = require('node:fs'), path = require('node:path');",
    "const method = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/review.cjs'));",
    `const result = method.review(${JSON.stringify(input)});`,
    "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'review.json'), JSON.stringify(result));",
  ].join("\n");
  const model = { complete: async () => ({ text: "```run_script\n" + script + "\n```", tokens: 0 }) } as ModelCallPort;
  let called = 0;
  await executeQueuedTrialRuns({
    store, objects, runs, model, sandbox: { run: async call => {
      called++;
      expect(call.inputFiles?.find(file => file.name === "scripts/review.cjs")?.contentBase64).toBe(method?.contentBase64);
      return executeScript(call);
    } }, modelProvider: "controlled-test-generator", modelId: "synthetic-no-charge", log: () => undefined,
  }, { orgId });
  const reject = scenario !== "aligned" && scenario !== "revision";
  expect(called).toBe(reject ? 3 : 1);
  const saved = await store.findForActor({ orgId, actorId: actor.userId, id: asyncTaskId });
  if (reject) {
    expect(saved?.status).toBe("failed");
    const code = scenario === "channel-mismatch" ? "S045_CHANNEL_MISMATCH"
      : scenario === "conflicting-rules" ? "S045_DUPLICATE_OR_CONFLICTING_RULE" : "S045_CONTENT_DIGEST_MISMATCH";
    expect(saved?.failureStderr).toContain(code);
    expect(saved?.artifacts).toHaveLength(0);
    return;
  }
  expect(saved?.status, saved?.failureStderr ?? "").toBe("succeeded");
  expect(saved?.versionId).toBe(versionId);
  expect(saved?.artifacts).toHaveLength(1);
  const bytes = await objects.get(saved!.artifacts[0]!.objectKey);
  expect(bytes).toBeTruthy();
  const output = BrandTerminologyOutput.parse(JSON.parse(Buffer.from(bytes!).toString("utf8")));
  expect(output).toEqual({
    scope: "brand-terminology-only", result: scenario === "aligned" ? "terminology-aligned" : "revision-requested",
    disposition: "human-review-required", artifactVersionId: "copy-v1", contentSha256: input.contentSha256,
    channel: "landing-page", styleguideVersion: "guide-v2",
    findings: scenario === "aligned" ? [
      { ruleId: "product-name", token: "WorkspaceX", status: "required-present", anchor: { start: 11, end: 21, quote: "WorkspaceX" } },
      { ruleId: "legacy-name", token: "SuperTool", status: "avoided", anchor: null },
    ] : [
      { ruleId: "product-name", token: "WorkspaceX", status: "required-missing", anchor: null },
      { ruleId: "legacy-name", token: "SuperTool", status: "forbidden-present", anchor: { start: 11, end: 20, quote: "SUPERTOOL" } },
    ],
  });
  const read = (user: string) => fetch(`${base}/skill-trial-runs/${asyncTaskId}`, { headers: headers(user) });
  const persisted = await read(actor.userId);
  expect(persisted.status).toBe(200);
  const readback = await persisted.json();
  expect(await (await read(actor.userId)).json()).toEqual(readback);
  expect((await read("other")).status).toBe(404);

  if (process.env.WORK_STACK_S045_EVIDENCE) {
    await writeFile(process.env.WORK_STACK_S045_EVIDENCE + "-" + scenario + ".json", JSON.stringify({
      versionId, methodDigest: method?.digest, asyncTaskId, output, readback,
      sha256: createHash("sha256").update(bytes!).digest("hex"),
    }, null, 2) + "\n");
  }
}, 60_000);
