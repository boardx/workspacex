import { deepStrictEqual, equal, ok } from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { test } from "node:test";
import { BoundDashboardDesignOutput } from "@repo/contracts/dashboard-design-candidate";
import { MetricDefinitionCandidateInput, MetricDefinitionCandidateOutput } from "@repo/contracts/metric-definition-candidate";
import { executeScript } from "../../../skill-sandbox/src/execute-script";
import { executeQueuedTrialRuns, type ExecuteTrialRunDeps } from "../../src/application/skill/execute-trial-run";
import { computeContentHash, versionContentHash } from "../../src/domain/artifact/content-hash";
import { toOrgId } from "../../src/domain/org-id";
import { verifySkillStarterPack } from "../../src/domain/skill/starter-pack";
import {
  dashboardDesignTrialScript, isExactDashboardDesignSourceCandidate, prepareDashboardDesignTrial,
} from "../../src/application/skill/prepare-dashboard-design-trial";
import { metricDefinitionTrialScript, prepareMetricDefinitionTrial } from "../../src/application/skill/prepare-metric-definition-trial";
import type { TrialRunRow } from "../../src/application/skill/trial-run-async-ports";

const orgId = toOrgId("synthetic-org");
const userId = "synthetic-member";
const actor = { orgId, userId };
const projectId = "synthetic-dashboard";
const draftName = "metric-definition-draft.json";
const trialRunId = "synthetic-metric-trial";
const objectKey = `skill-trial-runs/${trialRunId}/${draftName}`;
const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

async function load(packId: string, packVersion: string, versionId: string) {
  const path = new URL(`../../../../skills/starter-packs/${packId}/${packVersion}.json`, import.meta.url);
  const pack = verifySkillStarterPack(JSON.parse(await readFile(path, "utf8")), { packId, packVersion });
  const [skill] = pack.skills;
  ok(skill);
  const markdown = skill.files.find(file => file.path === "SKILL.md");
  ok(markdown);
  return {
    versionId, stableName: skill.stableName, name: skill.name, content: Buffer.from(markdown.contentBase64, "base64").toString(),
    package: { skillId: skill.stableName, versionId, files: skill.files },
  };
}

const [metricLegacy, metricExact, dashboard, legacy] = await Promise.all([
  load("work-metric-definition", "0.1.0", "pinned-s166"),
  load("work-metric-definition", "0.2.0", "pinned-s166-0.2.0"),
  load("work-dashboard-design", "0.2.0", "pinned-s163"),
  load("work-dashboard-design", "0.1.0", "pinned-s163-legacy"),
]);
async function execute(skill: typeof dashboard, text: string) {
  const script = text.split("\n").slice(1, -1).join("\n");
  const run = await executeScript({
    script, timeoutMs: 10_000,
    inputFiles: skill.package.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 })),
  });
  equal(run.exitCode, 0, run.stderr);
  equal(run.files.length, 1);
  return { name: run.files[0]!.name, bytes: Buffer.from(run.files[0]!.contentBase64, "base64") };
}

async function fixture(missingUnit = false, exactEnvelope = false) {
  const metric = exactEnvelope ? metricExact : metricLegacy;
  const scope = { projectId, population: "synthetic cases" };
  const fields = [{ key: "quantity", kind: "integer", ...(missingUnit ? {} : { unit: "cases" }) }];
  const anchor = "fields";
  const bytes = Buffer.from(JSON.stringify({ syntheticOnly: true, kind: "metric-field-catalog", scope, fields, anchor }));
  const metadata = { versionId: "catalog-v1", artifactId: "catalog-file", contentHash: versionContentHash([computeContentHash(bytes)]), sizeBytes: bytes.length };
  const evidence = { sourceId: metadata.artifactId, versionId: metadata.versionId, sha256: metadata.contentHash, anchor };
  const metricInput = MetricDefinitionCandidateInput.parse({
    syntheticOnly: true, intent: "Count cases from the declared quantity", scope,
    coordinate: { metricId: "weekly-cases", version: "1.0.0" }, evidence, fields,
    calculation: { kind: "sum", field: "quantity" }, window: "iso-week-utc", ownerRef: "synthetic-owner",
  });
  const inputEnvelope = JSON.stringify({
    compatibility: "S166-project-field-catalog-v1", projectId,
    source: { versionId: evidence.versionId, sha256: evidence.sha256 },
    intent: metricInput.intent, coordinate: metricInput.coordinate, window: metricInput.window,
    calculation: metricInput.calculation, ownerRef: metricInput.ownerRef,
  });
  let sampleInput = exactEnvelope ? inputEnvelope : JSON.stringify(metricInput);
  let pinned = metric;
  let allowed = true;
  let current = true;
  const sources = {
    readCurrentBytes: async (org: string, user: string, project: string, ref: { versionId: string; expectedSha256: string }) => {
      if (!allowed || !current || org !== orgId || user !== userId || project !== projectId ||
          ref.versionId !== evidence.versionId || ref.expectedSha256 !== evidence.sha256) throw Error("denied");
      return { bytes, metadata };
    },
  };
  const prepared = exactEnvelope ? await prepareMetricDefinitionTrial(sources, actor, sampleInput) : metricInput;
  ok(prepared);
  const executed = await execute(metric, metricDefinitionTrialScript(prepared));
  equal(executed.name, draftName);
  const original = MetricDefinitionCandidateOutput.parse(JSON.parse(executed.bytes.toString()));
  let stored = executed.bytes;
  const trial = (): TrialRunRow => ({
    id: trialRunId, actorId: userId, versionId: metric.versionId, sampleInput, status: "succeeded",
    output: null, durationMs: 1, tokens: 0, failureCode: null, failureStderr: null, attempts: 1,
    artifacts: [{ name: draftName, mime: "application/json", objectKey, sizeBytes: stored.length }],
  });
  const deps: Parameters<typeof prepareDashboardDesignTrial>[0] = {
    sources,
    store: { findForActor: async query => query.id === trialRunId && query.orgId === orgId && query.actorId === userId ? trial() : null },
    runs: { readPinnedSkills: async (org, pins) => org === orgId && pins[0] === metric.versionId ? [pinned] : [] },
    objects: { get: async key => key === objectKey ? stored : null },
  };
  const request = () => ({
    compatibility: "S163-metric-receipts-v1", projectId, intent: "Review synthetic cases",
    widgets: [{ widgetId: "cases", title: "Weekly cases", view: "trend", displayGrain: "week", expectedUnit: "cases",
      maxAgeMinutes: 120, metricTrial: { trialRunId, versionId: metric.versionId, sha256: sha(stored) } }],
  });
  return { deps, request, evidence, inputEnvelope, revoke: () => { allowed = false; }, rollover: () => { current = false; },
    changePin: () => { pinned = { ...dashboard, versionId: metric.versionId }; },
    replaceWithLegacyInput: () => { sampleInput = JSON.stringify(metricInput); },
    corruptCatalog: () => { bytes[0] = 32; },
    falsifyDefinition: () => { stored = Buffer.from(JSON.stringify({ ...original, definition: { ...original.definition, outputUnit: "fabricated" } })); },
  };
}

test("resolves an actual S166 draft and binds reviewed requirements to its exact stored identity", async () => {
  equal(isExactDashboardDesignSourceCandidate(dashboard), true);
  equal(isExactDashboardDesignSourceCandidate(legacy), false);
  const { deps, request, evidence } = await fixture();
  const prepared = await prepareDashboardDesignTrial(deps, actor, JSON.stringify(request()));
  ok(prepared);
  const result = await execute(dashboard, dashboardDesignTrialScript(prepared));
  const output = BoundDashboardDesignOutput.parse(JSON.parse(result.bytes.toString("utf8")));
  equal(output.projectId, projectId);
  equal(output.reviewStatus, "ready-for-review");
  equal(output.requiresHumanReview, true);
  const [item] = output.widgets;
  ok(item);
  deepStrictEqual(item.metric, { coordinate: { metricId: "weekly-cases", version: "1.0.0" },
    versionId: metricLegacy.versionId, sha256: request().widgets[0]!.metricTrial.sha256, unit: "cases", grain: "week" });
  deepStrictEqual(item.metricReceipt, { ...request().widgets[0]!.metricTrial, evidence, status: "pending-review", requiresReview: true });
  equal(item.requiredAccess, "project-read");
  if (process.env.WORK_STACK_S163_EVIDENCE) {
    await writeFile(process.env.WORK_STACK_S163_EVIDENCE,
      JSON.stringify({ subject: "0.2.0", output, sha256: sha(result.bytes) }, null, 2) + "\n");
  }
});

test("keeps missing metric units and pending input explicit", async () => {
  const { deps, request } = await fixture(true);
  const prepared = await prepareDashboardDesignTrial(deps, actor, JSON.stringify(request()));
  ok(prepared);
  const result = await execute(dashboard, dashboardDesignTrialScript(prepared));
  const output = BoundDashboardDesignOutput.parse(JSON.parse(result.bytes.toString("utf8")));
  equal(output.reviewStatus, "needs-resolution");
  deepStrictEqual(output.widgets[0]?.blockers, ["missing-metric-definition", "metric-draft-needs-input"]);
  equal(output.widgets[0]?.metric, null);
  equal(output.widgets[0]?.metricReceipt?.status, "needs-input");
});

test("rejects actor or project mismatch, wrong hash, missing source, forged output and wrong pin", async () => {
  const { deps, request, falsifyDefinition } = await fixture();
  const raw = request();
  const prepare = (value: unknown, by = actor) => prepareDashboardDesignTrial(deps, by, JSON.stringify(value));
  equal(await prepare(raw, { ...actor, userId: "other-member" }), null);
  equal(await prepare({ ...raw, projectId: "different" }), null);
  equal(await prepare({ ...raw, widgets: [{ ...raw.widgets[0], metricTrial: null }] }), null);
  equal(await prepare({ ...raw, widgets: [{ ...raw.widgets[0], metric: { unit: "pretend" } }] }), null);
  equal(await prepare({ ...raw, widgets: [{ ...raw.widgets[0], metricTrial: { ...raw.widgets[0]!.metricTrial, sha256: "0".repeat(64) } }] }), null);
  falsifyDefinition();
  equal(await prepare(request()), null);
  const wrong = await fixture();
  wrong.changePin();
  equal(await prepareDashboardDesignTrial(wrong.deps, actor, JSON.stringify(wrong.request())), null);
});

test("refuses a revoked, stale or corrupted catalog even when the stored trial still exists", async () => {
  const { deps, request, corruptCatalog } = await fixture();
  equal((await prepareDashboardDesignTrial(deps, actor, JSON.stringify(request())))?.widgets.length, 1);
  corruptCatalog();
  equal(await prepareDashboardDesignTrial(deps, actor, JSON.stringify(request())), null);
  for (const invalidate of ["rollover", "revoke"] as const) {
    const item = await fixture();
    item[invalidate]();
    equal(await prepareDashboardDesignTrial(item.deps, actor, JSON.stringify(item.request())), null);
  }
});


test("uses S166 0.2.0 envelope only and rechecks against current source", async () => {
  const current = await fixture(false, true);
  const { deps, request } = current;
  const prepared = await prepareDashboardDesignTrial(deps, actor, JSON.stringify(request()));
  ok(prepared);
  const result = await execute(dashboard, dashboardDesignTrialScript(prepared));
  const output = BoundDashboardDesignOutput.parse(JSON.parse(result.bytes.toString("utf8")));
  equal(output.widgets[0]?.metric?.versionId, metricExact.versionId);
  equal(output.widgets[0]?.metric?.unit, "cases");
  equal(output.widgets[0]?.metricReceipt?.status, "pending-review");
  if (process.env.WORK_STACK_S163_EVIDENCE) {
    await writeFile(process.env.WORK_STACK_S163_EVIDENCE + "-exact.json",
      JSON.stringify({ subject: "0.2.0", upstream: "S166/0.2.0", output, sha256: sha(result.bytes) }, null, 2) + "\n");
  }
  current.rollover();
  equal(await prepareDashboardDesignTrial(deps, actor, JSON.stringify(request())), null);
  const inline = await fixture(false, true);
  inline.replaceWithLegacyInput();
  equal(await prepareDashboardDesignTrial(inline.deps, actor, JSON.stringify(inline.request())), null);
});

test("worker runs exact S166 then S163 with stored refs and withholds stale downstream output", async () => {
  const fixtureData = await fixture(false, true);
  const { deps, request, inputEnvelope, rollover } = fixtureData;
  const records = new Map<string, TrialRunRow>();
  const bytes = new Map<string, Uint8Array>();
  const claims: Awaited<ReturnType<ExecuteTrialRunDeps["store"]["claimQueued"]>>[number][] = [];
  const failures: Parameters<ExecuteTrialRunDeps["store"]["fail"]>[0][] = [];
  let modelCalls = 0;
  let sandboxCalls = 0;
  let afterSandbox: (() => void) | undefined;
  const worker: ExecuteTrialRunDeps = {
    projectSources: deps.sources,
    store: {
      claimQueued: async org => org === actor.orgId ? claims.splice(0) : [],
      enqueue: async () => { throw Error("Unused port"); },
      succeed: async result => {
        const prior = records.get(result.id)!;
        records.set(result.id, { ...prior, ...result, status: "succeeded" });
      },
      fail: async failure => {
        failures.push(failure);
        const prior = records.get(failure.id)!;
        records.set(failure.id, { ...prior, status: "failed", failureCode: failure.code, failureStderr: failure.stderr });
      },
      findForActor: async query => query.orgId === orgId && query.actorId === userId ? records.get(query.id) ?? null : null,
    },
    runs: { readPinnedSkills: async (org, pins) => org === orgId ? [metricExact, dashboard].filter(pin => pins.includes(pin.versionId)) : [] },
    objects: {
      putOnce: async (key, content) => { equal(bytes.has(key), false); bytes.set(key, content); },
      get: async key => bytes.get(key) ?? null,
      head: async () => null,
    },
    sandbox: { run: async options => {
      sandboxCalls++;
      const result = await executeScript(options);
      afterSandbox?.();
      return result;
    } },
    model: { complete: async () => { modelCalls++; throw Error("Unexpected model call"); } },
    modelProvider: "none", modelId: "", log: () => undefined,
  };
  const run = async (id: string, versionId: string, sampleInput: string) => {
    const item = { id, actorId: userId, versionId, sampleInput };
    claims.push(item);
    records.set(id, { ...item, status: "running", output: null, durationMs: null, tokens: null, attempts: 0,
      artifacts: [], failureCode: null, failureStderr: null });
    equal(await executeQueuedTrialRuns(worker, { orgId }), 1);
    return records.get(id)!;
  };
  const definition = await run("registered-definition", metricExact.versionId, inputEnvelope);
  equal(definition.status, "succeeded");
  const definitionArtifact = definition.artifacts[0];
  ok(definitionArtifact);
  equal(definitionArtifact.name, "metric-definition-draft.json");
  const storedDefinition = bytes.get(definitionArtifact.objectKey);
  ok(storedDefinition);

  const draftRequest = request();
  const planInput = JSON.stringify({
    ...draftRequest, widgets: draftRequest.widgets.map(widget => ({ ...widget, metricTrial: {
      trialRunId: definition.id, versionId: definition.versionId, sha256: sha(storedDefinition),
    } })),
  });
  const plan = await run("registered-dashboard", dashboard.versionId, planInput);
  equal(plan.status, "succeeded");
  const draft = plan.artifacts[0];
  ok(draft);
  equal(draft.name, "dashboard-design-draft.json");
  const output = BoundDashboardDesignOutput.parse(JSON.parse(Buffer.from(bytes.get(draft.objectKey)!).toString()));
  equal(output.widgets[0]?.metricReceipt?.trialRunId, definition.id);
  equal(output.widgets[0]?.metric?.unit, "cases");
  equal(output.requiresHumanReview, true);

  afterSandbox = rollover;
  const stale = await run("stale-dashboard", dashboard.versionId, planInput);
  equal(stale.status, "failed");
  equal(stale.artifacts.length, 0);
  equal(bytes.size, 2);
  equal(failures.length, 1);
  equal(failures[0]?.id, stale.id);
  equal(failures[0]?.code, "DEPENDENCY_UNAVAILABLE");
  equal(sandboxCalls, 3);
  equal(modelCalls, 0);
});
