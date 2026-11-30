/** Isolated acceptance composition root. The regular API bootstrap never loads this file. */
import "reflect-metadata";
import { createHash, randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { Global, Module } from "@nestjs/common";
import { MODULE_METADATA } from "@nestjs/common/constants";
import { executeScript } from "../../skill-sandbox/src/execute-script";
import { importWorkPack } from "../tests/work-skill/support/catalog-fixture";
import { AGENT_RUN_STORE, type AgentRunStore, type ModelCallPort } from "../src/application/agent-run/ports";
import { ARTIFACT_REPOSITORY, OBJECT_STORE, type ArtifactRepository, type ObjectStore } from "../src/application/artifact/ports";
import { materializeArtifact } from "../src/application/artifact/materialize-artifact";
import { DATABASE_PORT, type DatabasePort } from "../src/application/ports/database.port";
import { executeQueuedTrialRuns } from "../src/application/skill/execute-trial-run";
import { PROJECT_SOURCE_BYTES } from "../src/application/skill/prepare-evidence-review-trial";
import { SYNTHETIC_TRIAL_PROJECT, type SyntheticTrialProject } from "../src/application/skill/synthetic-trial-project";
import { SKILL_TRIAL_RUN_STORE, type SkillTrialRunStore } from "../src/application/skill/trial-run-async-ports";
import type { CurrentProjectSourceBytes } from "../src/application/work-content/project-source-reader";
import { toOrgId } from "../src/domain/org-id";

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw Error(`Missing isolated fixture setting ${name}`);
  return value;
}
if (process.env.W030_CARRYOVER_BROWSER_FIXTURE !== "1" ||
    !process.env.WORKSPACEX_ISOLATION_ID ||
    !/^wsx_[a-f0-9]+$/u.test(required("WORKSPACEX_DB")) ||
    process.env.PGHOST !== "127.0.0.1") throw Error("Isolated W030 browser fixture required");

const rawOrg = required("W030_CARRYOVER_FIXTURE_ORG");
const actorId = required("W030_CARRYOVER_FIXTURE_MEMBER");
const adminId = required("W030_CARRYOVER_FIXTURE_ADMIN");
let projectId = process.env.W030_CARRYOVER_FIXTURE_PROJECT ?? "";
const receiptPath = required("W030_CARRYOVER_FIXTURE_RECEIPT");
if (!rawOrg.startsWith("org-fullstack-") || !actorId.startsWith("user-fullstack-") ||
    !adminId.startsWith("user-fullstack-") || actorId === adminId ||
    !/^\/tmp\/wsx-w030-carryover\.[a-zA-Z0-9]+\/receipt\.json$/u.test(receiptPath)) {
  throw Error("Synthetic W030 identity and temporary receipt path required");
}

const orgId = toOrgId(rawOrg);
const policy: SyntheticTrialProject = {
  resolveProject: async actor => actor.orgId === orgId && actor.userId === actorId && projectId ? projectId : null,
};

@Global()
@Module({ providers: [{ provide: SYNTHETIC_TRIAL_PROJECT, useValue: policy }], exports: [SYNTHETIC_TRIAL_PROJECT] })
class W030SyntheticHostFixture {}

Object.assign(process.env, {
  KERNEL_ALLOW_TEST_PRINCIPAL: "1",
  KERNEL_SKILL_TRIALRUN_AUTOSTART: "0",
  SKILL_STARTER_PACK_ROOT: resolve("../../skills/starter-packs"),
});
const { KernelModule } = await import("../src/kernel.module");
const imports: unknown[] = Reflect.getMetadata(MODULE_METADATA.IMPORTS, KernelModule) ?? [];
Reflect.defineMetadata(MODULE_METADATA.IMPORTS, [...imports, W030SyntheticHostFixture], KernelModule);
const { fullstackApp: app } = await import("./start-fullstack-smoke-api");
try {
  const base = await app.getUrl();
  if (!projectId) {
    const projectAdmin = required("W030_CARRYOVER_FIXTURE_PROJECT_ADMIN");
    if (!projectAdmin.startsWith("user-fullstack-") || projectAdmin === actorId) throw Error("Synthetic project admin required");
    const headers = { "x-kernel-test-principal": `${projectAdmin}:${orgId}`, "content-type": "application/json" };
    const created = await fetch(`${base}/projects`, {
      method: "POST", headers, body: JSON.stringify({ orgId, name: "W030 isolated carryover project", kind: "workshop", blueprintVersionId: null }),
    });
    if (created.status !== 201) throw Error(`Fixture project setup failed: ${created.status}`);
    const project = await created.json() as { id?: unknown };
    if (typeof project.id !== "string" || !project.id) throw Error("Missing created project ID");
    projectId = project.id;
    const membership = await fetch(`${base}/projects/${encodeURIComponent(projectId)}/members`, {
      method: "POST", headers, body: JSON.stringify({ projectId, subject: { kind: "orgUser", ref: actorId }, projectRole: "member", isHost: false }),
    });
    if (membership.status !== 201) throw Error(`Fixture ordinary member setup failed: ${membership.status}`);
  }

  const db = app.get<DatabasePort>(DATABASE_PORT);
  const member = await db.withTenant(orgId, async tx => (await tx.query(
    "SELECT 1 FROM project_memberships WHERE org_id=$1 AND project_id=$2 AND user_id=$3 AND project_role='member' AND NOT is_host",
    [orgId, projectId, actorId],
  )).rows.length === 1);
  if (!member) throw Error("Fixture requires an existing ordinary non-host project member");

  const pack = await importWorkPack(base, `${adminId}:${orgId}`, "work-sprint-capacity", "0.2.0");
  const versionId = pack.versionIds[0];
  if (!versionId || pack.versionIds.length !== 1) throw Error("Expected exact S070 candidate");
  const objects = app.get<ObjectStore>(OBJECT_STORE);
  const store = app.get<SkillTrialRunStore>(SKILL_TRIAL_RUN_STORE);
  const runs = app.get<AgentRunStore>(AGENT_RUN_STORE);
  const sources = app.get<CurrentProjectSourceBytes>(PROJECT_SOURCE_BYTES);
  const repo = app.get<ArtifactRepository>(ARTIFACT_REPOSITORY);
  const window = { start: "2026-11-02", end: "2026-11-06" };
  const fixture = {
    syntheticOnly: true, market: "US", startDate: window.start, endDate: window.end, ceremonyHours: 0,
    members: [{ principalId: "synthetic-roster", allocation: 1, ptoDates: [], onCallDates: [], recurringMeetingHoursPerWeek: 0 }],
    mustItems: [], carryover: [{ candidateId: "repeat-estimate", tier: "must", remainingPersonDays: 4,
      estimateSource: "carryover-remaining", carryReason: "underestimated", carryCount: 2 }],
  };
  const current = await materializeArtifact({ store: objects, repo, ids: { next: () => randomUUID() } }, {
    orgId, projectId, actorId, source: "upload", title: "W030 synthetic carryover evidence",
    parts: { original: Buffer.from(JSON.stringify(fixture)) },
  });
  const response = await fetch(`${base}/skill-versions/${versionId}/trial-run`, {
    method: "POST", headers: { "x-kernel-test-principal": `${actorId}:${orgId}`, "content-type": "application/json" },
    body: JSON.stringify({ versionId, sampleInput: JSON.stringify({
      compatibility: "S070-project-carryover-capacity-v1",
      source: { artifactId: current.artifactId, versionId: current.versionId, sha256: current.contentHash },
    }) }),
  });
  if (response.status !== 201) throw Error(`S070 fixture trial admission failed: ${response.status}`);
  const { asyncTaskId } = await response.json() as { asyncTaskId: string };
  await executeQueuedTrialRuns({
    store, objects, runs, projectSources: sources, syntheticTrialProject: policy,
    model: { complete: async () => { throw Error("Isolated carryover fixture must not call a model"); } } as ModelCallPort,
    sandbox: { run: executeScript }, modelProvider: "unused", modelId: "", log: () => undefined,
  }, { orgId });
  const trial = await store.findForActor({ orgId, actorId, id: asyncTaskId });
  const artifact = trial?.artifacts[0];
  if (trial?.status !== "succeeded" || trial.artifacts.length !== 1 || artifact?.name !== "sprint-carryover-source-draft.json") {
    throw Error(`S070 fixture trial failed: ${trial?.failureCode ?? "no output"}`);
  }
  const bytes = await objects.get(artifact.objectKey);
  if (!bytes || bytes.byteLength !== artifact.sizeBytes) throw Error("S070 fixture output unavailable");
  await writeFile(receiptPath, JSON.stringify({
    projectId, window, trialRunId: trial.id, versionId, expectedSha256: createHash("sha256").update(bytes).digest("hex"),
  }) + "\n", { mode: 0o600, flag: "wx" });
  process.stdout.write("w030-carryover-fixture-ready\n");
} catch (error) {
  await app.close();
  throw error;
}
