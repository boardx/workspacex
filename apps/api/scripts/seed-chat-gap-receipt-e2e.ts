import { createHash, randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { executeScript } from "../../skill-sandbox/src/execute-script";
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
if (process.env.CHAT_E2E_FIXTURE !== "1" || process.env.CHAT_E2E_GAP_RECEIPT !== "1" ||
    !/^wsx_[a-f0-9]+$/.test(required("WORKSPACEX_DB"))) throw new Error("Isolated fixture required");

const orgId = toOrgId(required("CHAT_E2E_ORG_ID"));
const actorId = required("CHAT_E2E_VISION_CREDIT_USER_ID");
const projectId = required("CHAT_E2E_RESTRUCTURE_PROJECT_ID");
const admin = `${required("CHAT_E2E_USER_ID")}-canvas-admin`;
Object.assign(process.env, {
  KERNEL_ALLOW_TEST_PRINCIPAL: "1", KERNEL_AGENT_RUN_AUTOSTART: "0", KERNEL_SKILL_TRIALRUN_AUTOSTART: "0",
  SKILL_STARTER_PACK_ROOT: resolve("../../skills/starter-packs"),
});
const app = await (await import("../src/main")).createApp();
try {
  await app.listen(0, "127.0.0.1");
  const base = await app.getUrl();
  const review = await importWorkPack(base, `${admin}:${orgId}`, "work-evidence-review", "0.1.0");
  const synthesis = await importWorkPack(base, `${admin}:${orgId}`, "work-research-synthesis", "0.1.0");
  const reviewVersionId = review.versionIds[0]!;
  const versionId = synthesis.versionIds[0]!;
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

  const quote = "metric=processed; scope=pilot; period=week-01; unit=items; value=18";
  const file = await materializeArtifact({ store: objects, repo, ids: { next: () => randomUUID() } }, {
    orgId, projectId, actorId, source: "upload", title: "Synthetic counts", parts: { original: Buffer.from(quote) },
  });
  const claims = [18, 19, 20].map(value => ({ claimId: `claim-${value}`, metric: "processed", scope: "pilot", period: "week-01", unit: "items", value }));
  const reviewed = await run(reviewVersionId, {
    compatibility: "S171-project-evidence-trial-v1", projectId, syntheticOnly: true, claims,
    observations: claims.map(claim => ({
      evidenceId: `source-${claim.claimId}`, claimId: claim.claimId, quote,
      source: { versionId: file.versionId, contentHash: file.contentHash,
        anchor: { kind: "utf8-byte-range", start: 0, end: Buffer.byteLength(quote) } },
    })),
  }, "comparison.json");
  const gapReceipt = await run(versionId, {
    compatibility: "S063-saved-evidence-gap-v1", projectId, reviewTrialRunId: reviewed.trialRunId,
    reviewVersionId, expectedSha256: reviewed.expectedSha256,
  }, "evidence-gaps.json");
  await writeFile(required("CHAT_E2E_GAP_RECEIPT_FILE"), JSON.stringify(gapReceipt), { mode: 0o600 });
} finally {
  await app.close();
}
