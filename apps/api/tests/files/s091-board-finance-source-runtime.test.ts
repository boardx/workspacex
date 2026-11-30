import { createHash, randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { BoundBoardFinanceReadinessOutput } from "@repo/contracts/board-finance-readiness-candidate";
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


const orgId = toOrgId("r127-board-finance-" + randomUUID());
const projectId = "p-" + orgId;
const actor = { orgId, projectId, userId: "member" };
const headers = (user: string) => ({ "content-type": "application/json", "x-kernel-test-principal": `${user}:${orgId}` });
let app: Awaited<ReturnType<typeof import("../../src/main")["createApp"]>>;
let base: string;
const packNames = {
  operating: "work-fp-and-a-forecast", variance: "work-variance-analysis",
  liquidity: "work-cash-flow-forecast", board: "work-board-finance-pack",
} as const;
type Key = keyof typeof packNames;
const versions = new Map<Key, string>();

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
  const principal = `admin:${orgId}`;
  for (const key of Object.keys(packNames) as Key[]) {
    const imported = await importWorkPack(base, principal, packNames[key], "0.2.0");
    expect(imported.versionIds).toHaveLength(1);
    versions.set(key, imported.versionIds[0]!);
  }
}, 120_000);

afterAll(async () => {
  await app?.close();
  await resetOrgs(orgId);
});


it("runs authorized finance drafts to stored board-review readiness and rechecks all underlying sources", async () => {
  const objects = app.get<ObjectStore>(OBJECT_STORE);
  const runs = app.get<AgentRunStore>(AGENT_RUN_STORE);
  const store = app.get<SkillTrialRunStore>(SKILL_TRIAL_RUN_STORE);
  const sources = app.get<CurrentProjectSourceBytes>(PROJECT_SOURCE_BYTES);
  const files = { store: objects, repo: app.get<ArtifactRepository>(ARTIFACT_REPOSITORY), ids: { next: () => randomUUID() } };
  const month = "2026-10";
  const currency = "USD";
  const common = { syntheticOnly: true, currency };
  const data = (value: string, evidenceId: string) => ({ value, evidenceId });
  const observations = (prices: number[]) => prices.map((unitPriceMinor, index) => ({
    sku: "sku-" + index, unitPriceMinor, units: 1, evidenceRef: "item-" + index,
  }));
  const horizon = { ...common, startDate: "2026-10-01", endDate: "2026-10-31" };
  const downside = { ...horizon, kind: "downside",
    movements: [{ id: "loss", date: "2026-10-15", netMinorUnits: "-120", evidenceId: "cash-out" }] };
  const upload = (input: unknown, artifactId?: string) => materializeArtifact(files, {
    orgId, projectId, actorId: actor.userId, source: "upload", artifactId,
    title: "Synthetic board-finance source", parts: { original: Buffer.from(JSON.stringify(input)) },
  });
  const [drivers, actual, baseline, opening, baseFile, downsideFile] = await Promise.all([
    upload({ ...common, drivers: [{ month, scenario: "base",
      unitVolume: data("100", "volume"), unitPrice: data("30", "price"),
      variableCostPerUnit: data("20", "variable"), fixedCost: data("500", "fixed") }] }),
    upload({ ...common, period: month, kind: "actual", observations: observations([10, 4]) }),
    upload({ ...common, period: month, kind: "budget", observations: observations([4, 10]) }),
    upload({ ...horizon, kind: "opening", opening: { amountMinorUnits: "100", evidenceId: "opening" } }),
    upload({ ...horizon, kind: "base", movements: [] }), upload(downside),
  ]);
  const ref = (file: typeof drivers) => ({ versionId: file.versionId, sha256: file.contentHash });
  const endpoints = {
    operating: { compatibility: "S079-project-operating-forecast-v1", projectId, source: ref(drivers) },
    variance: { compatibility: "S085-project-sources-v1", projectId, actual: ref(actual), baseline: ref(baseline) },
    liquidity: { compatibility: "S081-project-forecast-v1", projectId, opening: ref(opening), base: ref(baseFile), downside: ref(downsideFile) },
  };
  const get = (id: string) => store.findForActor({ orgId, actorId: actor.userId, id });
  const send = (key: Key, userId: string, body: unknown) => {
    const versionId = versions.get(key)!;
    return fetch(`${base}/skill-versions/${versionId}/trial-run`, {
      method: "POST", headers: headers(userId), body: JSON.stringify({ versionId, sampleInput: JSON.stringify(body) }),
    });
  };
  const accept = async (key: Key, body: unknown) => {
    const response = await send(key, actor.userId, body);
    expect(response.status, await response.clone().text()).toBe(201);
    return (await response.json()).asyncTaskId as string;
  };
  const invoked: Key[] = [];
  const methodDigests: Partial<Record<Key, string>> = {};
  const methods = { operating: "scripts/forecast.cjs", variance: "scripts/bridge.cjs", liquidity: "scripts/forecast.cjs", board: "scripts/readiness.cjs" };
  let modelCalls = 0;
  const tick = async (key: Key, afterSandbox?: () => Promise<unknown>) => {
    const [pin] = await runs.readPinnedSkills(orgId, [versions.get(key)!]);
    const method = pin?.package?.files.find(file => file.path === methods[key]);
    expect(pin?.content).toContain("version: 0.2.0");
    expect(method).toBeDefined();
    methodDigests[key] = method!.digest;
    return executeQueuedTrialRuns({
      store, objects, runs, projectSources: sources,
      model: { complete: async () => { modelCalls++; throw Error("Unexpected model call"); } },
      sandbox: { run: async call => {
        expect(call.inputFiles?.find(file => file.name === method!.path)?.contentBase64).toBe(method!.contentBase64);
        invoked.push(key);
        const result = await executeScript(call);
        await afterSandbox?.();
        return result;
      } }, modelProvider: "none", modelId: "", log: () => undefined,
    }, { orgId });
  };
  const digest = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
  const artifact = async (id: string) => {
    const trial = await get(id);
    expect(trial?.status, trial?.failureStderr ?? "").toBe("succeeded");
    expect(trial?.artifacts).toHaveLength(1);
    const bytes = await objects.get(trial!.artifacts[0]!.objectKey);
    expect(bytes).toBeTruthy();
    return { trial, bytes: Buffer.from(bytes!), sha256: digest(bytes!) };
  };
  const source = async (key: keyof typeof endpoints) => {
    const trialRunId = await accept(key, endpoints[key]);
    await tick(key);
    return { trialRunId, versionId: versions.get(key)!, sha256: (await artifact(trialRunId)).sha256 };
  };
  const operating = await source("operating");
  const variance = await source("variance");
  const liquidity = await source("liquidity");
  const request = { compatibility: "S091-current-finance-trials-v1", projectId, month, currency, operating, variance, liquidity };
  const denied = {
    actor: (await send("board", "other", request)).status,
    project: (await send("board", actor.userId, { ...request, projectId: "other-project" })).status,
    digest: (await send("board", actor.userId, { ...request, variance: { ...variance, sha256: "0".repeat(64) } })).status,
    inline: (await send("board", actor.userId, { ...request, observedMinorUnits: "1" })).status,
  };
  expect(denied).toEqual({ actor: 404, project: 404, digest: 404, inline: 404 });
  const id = await accept("board", request);
  await tick("board");
  const saved = await artifact(id);
  const output = BoundBoardFinanceReadinessOutput.parse(JSON.parse(saved.bytes.toString("utf8")));
  expect(output.projectId).toBe(projectId);
  expect(output.validation).toBe("needs-follow-up");
  expect(output.requiresHumanReview).toBe(true);
  expect(output.sections).toMatchObject({
    operating: { status: "available-for-review", observedMinorUnits: "500", receipt: operating },
    variance: { status: "needs-follow-up", observedMinorUnits: "6", receipt: variance },
    liquidity: { status: "needs-follow-up", observedMinorUnits: "-20", receipt: liquidity },
  });
  const receipt = (userId: string) => fetch(`${base}/skill-trial-runs/${id}`, { headers: headers(userId) });
  const response = await receipt(actor.userId);
  expect(response.status).toBe(200);
  const readback = await response.json();
  expect(readback).toMatchObject({ status: "succeeded", trialRun: { versionId: versions.get("board"), artifacts: saved.trial?.artifacts } });
  expect((await receipt("other")).status).toBe(404);

  const staleId = await accept("board", request);
  await tick("board", () => upload({ ...downside, movements: [] }, downsideFile.artifactId));
  const stale = await get(staleId);
  expect(stale).toMatchObject({ status: "failed", failureCode: "DEPENDENCY_UNAVAILABLE", artifacts: [] });
  expect((await send("board", actor.userId, request)).status).toBe(404);
  expect(invoked).toEqual(["operating", "variance", "liquidity", "board", "board"]);
  expect(modelCalls).toBe(0);

  if (process.env.WORK_STACK_S091_HTTP_EVIDENCE) await writeFile(process.env.WORK_STACK_S091_HTTP_EVIDENCE,
    JSON.stringify({ request, id, staleId, denied, output, readback, sha256: saved.sha256,
      staleCode: stale?.failureCode, staleArtifacts: stale?.artifacts, methodDigests, invoked, modelCalls }, null, 2) + "\n");
}, 60_000);
