import { createHash, randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { BoundOperatingForecastOutput } from "@repo/contracts/operating-forecast-candidate";
import { addOrgMember, addProjectMember, asApp, ensureDatabase, migrateOnce, resetOrgs, seedOrg } from "../support/db";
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


const orgId = toOrgId("r121-operating-" + randomUUID());
const projectId = "p-" + orgId;
const otherProjectId = "other-" + projectId;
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
  await asApp(orgId, c => c.query(
    "INSERT INTO projects (id, org_id, name, kind) VALUES ($1, $2, 'Other project', 'workshop')",
    [otherProjectId, orgId],
  ));
  await addProjectMember(orgId, projectId, actor.userId, "member", null);
  await addProjectMember(orgId, otherProjectId, actor.userId, "member", null);
  Object.assign(process.env, {
    KERNEL_ALLOW_TEST_PRINCIPAL: "1", KERNEL_QUIET: "1", KERNEL_AGENT_RUN_AUTOSTART: "0",
    KERNEL_SKILL_TRIALRUN_AUTOSTART: "0", SKILL_STARTER_PACK_ROOT: resolve("../../skills/starter-packs"),
  });
  app = await (await import("../../src/main")).createApp();
  await app.listen(0, "127.0.0.1");
  base = await app.getUrl();
  const imported = await importWorkPack(base, `admin:${orgId}`, "work-fp-and-a-forecast", "0.2.0");
  expect(imported.versionIds).toHaveLength(1);
  [versionId] = imported.versionIds as [string];
}, 120_000);

afterAll(async () => {
  await app?.close();
  await resetOrgs(orgId);
});


it("prepares an operating forecast draft from an authorized current source and withholds output after a source changes", async () => {
  const objects = app.get<ObjectStore>(OBJECT_STORE);
  const runs = app.get<AgentRunStore>(AGENT_RUN_STORE);
  const store = app.get<SkillTrialRunStore>(SKILL_TRIAL_RUN_STORE);
  const sources = app.get<CurrentProjectSourceBytes>(PROJECT_SOURCE_BYTES);
  const files = { store: objects, repo: app.get<ArtifactRepository>(ARTIFACT_REPOSITORY), ids: { next: () => randomUUID() } };
  const baseRow = {
    month: "2026-10", scenario: "base",
    unitVolume: { value: "100", evidenceId: "volume" }, unitPrice: { value: "30", evidenceId: "price" },
    variableCostPerUnit: { value: "20", evidenceId: "variable" }, fixedCost: { value: "500", evidenceId: "fixed" },
  };
  const document = {
    syntheticOnly: true, currency: "USD", drivers: [
      baseRow, { ...baseRow, scenario: "downside", unitVolume: { value: "30", evidenceId: "downside-volume" } },
    ],
  };
  const upload = (input: unknown, artifactId?: string) => materializeArtifact(files, {
    orgId, projectId, actorId: actor.userId, source: "upload", artifactId,
    title: "Synthetic operating drivers", parts: { original: Buffer.from(JSON.stringify(input)) },
  });
  const file = await upload(document);
  const invalid = await upload({ ...document, currency: "EUR" });
  const ref = (item: typeof file) => ({ versionId: item.versionId, sha256: item.contentHash });
  const request = { compatibility: "S079-project-operating-forecast-v1", projectId, source: ref(file) };
  const submit = (user: string, input: unknown = request) => fetch(`${base}/skill-versions/${versionId}/trial-run`, {
    method: "POST", headers: headers(user), body: JSON.stringify({ versionId, sampleInput: JSON.stringify(input) }),
  });
  const denied = {
    outsider: (await submit("other")).status,
    wrongProject: (await submit(actor.userId, { ...request, projectId: otherProjectId })).status,
    digest: (await submit(actor.userId, { ...request, source: { ...request.source, sha256: "0".repeat(64) } })).status,
    mismatchedCurrency: (await submit(actor.userId, { ...request, source: ref(invalid) })).status,
    callerValues: (await submit(actor.userId, { ...request, drivers: document.drivers })).status,
  };
  expect(denied).toEqual({ outsider: 404, wrongProject: 404, digest: 404, mismatchedCurrency: 404, callerValues: 404 });
  const [skill] = await runs.readPinnedSkills(orgId, [versionId]);
  expect(skill?.content).toContain("version: 0.2.0");
  const method = skill?.package?.files.find(item => item.path === "scripts/forecast.cjs");
  expect(method).toBeDefined();
  const accept = async () => {
    const response = await submit(actor.userId);
    expect(response.status, await response.clone().text()).toBe(201);
    return (await response.json()).asyncTaskId as string;
  };
  let sandboxCalls = 0;
  let modelCalls = 0;
  const tick = (afterSandbox?: () => Promise<unknown>) => executeQueuedTrialRuns({
    store, objects, runs, projectSources: sources,
    model: { complete: async () => { modelCalls++; throw new Error("Unexpected model call"); } },
    sandbox: { run: async call => {
      sandboxCalls++;
      expect(call.inputFiles?.find(file => file.name === "scripts/forecast.cjs")?.contentBase64).toBe(method?.contentBase64);
      const result = await executeScript(call);
      await afterSandbox?.();
      return result;
    } }, modelProvider: "none", modelId: "", log: () => undefined,
  }, { orgId });
  const read = (id: string, userId: string) => store.findForActor({ orgId, actorId: userId, id });
  const id = await accept();
  await tick();
  const row = await read(id, actor.userId);
  expect(row?.status, row?.failureStderr ?? "").toBe("succeeded");
  expect(row?.artifacts).toHaveLength(1);
  const bytes = await objects.get(row!.artifacts[0]!.objectKey);
  const output = BoundOperatingForecastOutput.parse(JSON.parse(Buffer.from(bytes!).toString("utf8")));
  expect(output.source).toEqual({ ...request.source, projectId, artifactId: file.artifactId });
  expect(output.requiresHumanReview).toBe(true);
  expect(output.rows.map(row => row.drivers)).toEqual(document.drivers);
  expect(output.rows.map(row => [row.status, row.operatingResultMinorUnits])).toEqual([["profit", "500"], ["loss", "-200"]]);
  const receipt = await fetch(`${base}/skill-trial-runs/${id}`, { headers: headers(actor.userId) });
  expect(receipt.status).toBe(200);
  const readback = await receipt.json();
  expect(readback).toMatchObject({ status: "succeeded", trialRun: { versionId, artifacts: row?.artifacts } });
  expect((await fetch(`${base}/skill-trial-runs/${id}`, { headers: headers("other") })).status).toBe(404);

  const staleId = await accept();
  await tick(() => upload({ ...document, drivers: [{ ...baseRow, unitVolume: { ...baseRow.unitVolume, value: "110" } }, document.drivers[1]] }, file.artifactId));
  const stale = await read(staleId, actor.userId);
  expect(stale?.status).toBe("failed");
  expect(stale?.failureStderr).toContain("Project evidence unavailable or stale");
  expect(stale?.artifacts).toEqual([]);
  expect((await submit(actor.userId)).status).toBe(404);
  expect({ sandboxCalls, modelCalls }).toEqual({ sandboxCalls: 2, modelCalls: 0 });

  if (process.env.WORK_STACK_S079_HTTP_EVIDENCE) {
    await writeFile(process.env.WORK_STACK_S079_HTTP_EVIDENCE, JSON.stringify({
      id, staleId, versionId, methodDigest: method?.digest, denied, output, readback,
      artifactSha256: createHash("sha256").update(bytes!).digest("hex"),
      staleStatus: stale?.status, staleArtifacts: stale?.artifacts.length, sandboxCalls, modelCalls,
    }, null, 2) + "\n");
  }
}, 60_000);
