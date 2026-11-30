import { createHash, randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { executeScript } from "../../skill-sandbox/src/execute-script";
import { asApp } from "../tests/support/db";
import { importWorkPack } from "../tests/work-skill/support/catalog-fixture";
import { AGENT_RUN_STORE, type AgentRunStore, type ModelCallPort } from "../src/application/agent-run/ports";
import { ARTIFACT_REPOSITORY, OBJECT_STORE, type ArtifactRepository, type ObjectStore } from "../src/application/artifact/ports";
import { materializeArtifact } from "../src/application/artifact/materialize-artifact";
import { executeQueuedTrialRuns } from "../src/application/skill/execute-trial-run";
import { PROJECT_SOURCE_BYTES } from "../src/application/skill/prepare-evidence-review-trial";
import { SKILL_TRIAL_RUN_STORE, type SkillTrialRunStore } from "../src/application/skill/trial-run-async-ports";
import type { CurrentProjectSourceBytes } from "../src/application/work-content/project-source-reader";
import { toOrgId } from "../src/domain/org-id";

function required(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing fixture setting ${name}`);
  return value;
}
if (process.env.CHAT_E2E_FIXTURE !== "1" || process.env.CHAT_E2E_TASK_GATES_RECEIPT !== "1" ||
    !/^wsx_[a-f0-9]+$/.test(required("WORKSPACEX_DB"))) throw new Error("Isolated fixture required");

const orgId = toOrgId(required("CHAT_E2E_ORG_ID"));
const actorId = required("CHAT_E2E_VISION_CREDIT_USER_ID");
const projectId = required("CHAT_E2E_RESTRUCTURE_PROJECT_ID");
const admin = `${required("CHAT_E2E_USER_ID")}-canvas-admin`;
await asApp(orgId, async client => {
  const updated = await client.query(
    "UPDATE project_memberships SET project_role='member' WHERE org_id=$1 AND project_id=$2 AND user_id=$3",
    [orgId, projectId, actorId],
  );
  if (updated.rowCount !== 1) throw new Error("Expected one isolated project membership");
});

Object.assign(process.env, {
  KERNEL_ALLOW_TEST_PRINCIPAL: "1", KERNEL_AGENT_RUN_AUTOSTART: "0", KERNEL_SKILL_TRIALRUN_AUTOSTART: "0",
  SKILL_STARTER_PACK_ROOT: resolve("../../skills/starter-packs"),
});
const app = await (await import("../src/main")).createApp();
try {
  await app.listen(0, "127.0.0.1");
  const base = await app.getUrl();
  const notesPack = await importWorkPack(base, `${admin}:${orgId}`, "work-meeting-notes", "0.2.0");
  const imported = await importWorkPack(base, `${admin}:${orgId}`, "work-task-gates", "0.2.0");
  const versionId = imported.versionIds[0]!;
  const objects = app.get<ObjectStore>(OBJECT_STORE);
  const store = app.get<SkillTrialRunStore>(SKILL_TRIAL_RUN_STORE);
  const repo = app.get<ArtifactRepository>(ARTIFACT_REPOSITORY);
  const projectSources = app.get<CurrentProjectSourceBytes>(PROJECT_SOURCE_BYTES);
  const runs = app.get<AgentRunStore>(AGENT_RUN_STORE);

  async function run(version: string, input: unknown, fileName: string) {
    const response = await fetch(`${base}/skill-versions/${version}/trial-run`, {
      method: "POST", headers: { "x-kernel-test-principal": `${actorId}:${orgId}`, "content-type": "application/json" },
      body: JSON.stringify({ versionId: version, sampleInput: JSON.stringify(input) }),
    });
    if (response.status !== 201) throw new Error(`Fixture trial admission: ${response.status}`);
    const { asyncTaskId } = await response.json() as { asyncTaskId: string };
    await executeQueuedTrialRuns({
      store, objects, runs, projectSources,
      model: { complete: async () => { throw new Error("Fixture must not call a model"); } } as ModelCallPort,
      sandbox: { run: executeScript }, modelProvider: "unused", modelId: "", log: () => undefined,
    }, { orgId });
    const row = await store.findForActor({ orgId, actorId, id: asyncTaskId });
    const artifact = row?.artifacts.find(item => item.name === fileName);
    if (row?.status !== "succeeded" || !artifact) throw new Error(`Fixture trial failed: ${row?.failureCode} ${row?.failureStderr}`);
    const bytes = await objects.get(artifact.objectKey);
    if (!bytes) throw new Error("Missing fixture artifact");
    return { trialRunId: row.id, versionId: version, expectedSha256: createHash("sha256").update(bytes).digest("hex") };
  }

  const lines = [
    "PROPOSAL D1 | Consider the old scope.",
    "COMMIT D1 | I will prepare the old scope.",
    "REPLACE D1 WITH D2 | Consider the replacement scope.",
    "COMMIT D2 | I will prepare the replacement scope.",
    "CONDITIONAL D3 IF inventory sign-off | Prepare staging.",
    "COMMIT D3 | I will prepare the staging area.",
  ];
  const files = { store: objects, repo, ids: { next: () => randomUUID() } };
  const upload = (input: string[], title: string, artifactId?: string) => materializeArtifact(files, {
    orgId, projectId, actorId, source: "upload", artifactId, title,
    parts: { original: Buffer.from(input.join("\n")) },
  });
  const prepare = async (source: Awaited<ReturnType<typeof upload>>) => {
    const meetingReceipt = await run(notesPack.versionIds[0]!, {
      compatibility: "S006-project-notes-v1", projectId, source: { versionId: source.versionId, sha256: source.contentHash },
    }, "meeting-notes-draft.json");
    return run(versionId, { compatibility: "S017-s006-draft-v1", projectId, meetingReceipt }, "task-gates-draft.json");
  };

  const currentSource = await upload(lines, "Current synthetic notes");
  const current = await prepare(currentSource);
  const original = await upload(lines, "Revised synthetic notes");
  const stale = await prepare(original);
  await upload([lines[0]!], "Revised synthetic notes", original.artifactId);
  await writeFile(required("CHAT_E2E_TASK_GATES_RECEIPT_FILE"), JSON.stringify({ current, stale, currentSource: { artifactId: currentSource.artifactId, versionId: currentSource.versionId, contentHash: currentSource.contentHash } }), { mode: 0o600 });
} finally {
  await app.close();
}
