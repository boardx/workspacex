import { createHash, randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { AuditJournalControlOutput } from "@repo/contracts/audit-journal-control-candidate";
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
import { SkillTrialRunController } from "../../src/interface/controllers/skill-trial-run.controller";
import type { SyntheticTrialProject } from "../../src/application/skill/synthetic-trial-project";

const orgId = toOrgId("s086-journal-" + randomUUID());
const projectId = "p-" + orgId;
const actor = { orgId, projectId, userId: "member" };
const syntheticTrialProject: SyntheticTrialProject = {
  resolveProject: async caller => caller.orgId === orgId && caller.userId === actor.userId ? projectId : null,
};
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
  Object.assign(app.get(SkillTrialRunController), { syntheticTrialProject });
  await app.listen(0, "127.0.0.1");
  base = await app.getUrl();
  const imported = await importWorkPack(base, `admin:${orgId}`, "work-audit-evidence", "0.5.0");
  expect(imported.versionIds).toHaveLength(1);
  [versionId] = imported.versionIds as [string];
}, 120_000);

afterAll(async () => {
  await app?.close();
  await resetOrgs(orgId);
});

it("runs exact S086 0.6.0 through HTTP, PG and the isolated worker and revalidates saved output", async () => {
  const runs = app.get<AgentRunStore>(AGENT_RUN_STORE);
  const store = app.get<SkillTrialRunStore>(SKILL_TRIAL_RUN_STORE);
  const objects = app.get<ObjectStore>(OBJECT_STORE);
  const sources = app.get<CurrentProjectSourceBytes>(PROJECT_SOURCE_BYTES);
  const [loaded] = await runs.readPinnedSkills(orgId, [versionId]);
  expect(loaded?.content).toContain("version: 0.6.0");
  const method = loaded?.package?.files.find(file => file.path === "scripts/prepare.cjs");
  expect(method).toBeDefined();

  const timestamp = (hour: string) => `2026-01-05T${hour}:00:00.000Z`;
  const postings = { kind: "synthetic-journal-postings",
    entries: ["clean", "late-self", "missing"].map(entryId => ({ entryId, preparerId: "preparer", postedAt: timestamp("10") })) };
  const approvals = { kind: "synthetic-journal-approvals", entries: [
    { entryId: "clean", approvalId: "independent", reviewerId: "reviewer", approvedAt: timestamp("09") },
    { entryId: "late-self", approvalId: "late", reviewerId: "preparer", approvedAt: timestamp("11") },
    { entryId: "orphan", approvalId: "orphan-review", reviewerId: "reviewer", approvedAt: timestamp("08") },
  ] };
  const upload = (input: unknown, artifactId?: string) => materializeArtifact({
    store: objects, repo: app.get<ArtifactRepository>(ARTIFACT_REPOSITORY), ids: { next: () => randomUUID() },
  }, { orgId, projectId, actorId: actor.userId, source: "upload", artifactId,
    title: "Synthetic journal source", parts: { original: Buffer.from(JSON.stringify(input)) },
  });
  const [postingFile, approvalFile] = await Promise.all([upload(postings), upload(approvals)]);
  const ref = (file: typeof postingFile) => ({ versionId: file.versionId, expectedSha256: file.contentHash });
  const request = { compatibility: "W038-audit-journal-raw-v1", projectId, postings: ref(postingFile), approvals: ref(approvalFile) };
  const submit = (sample: unknown, user = actor.userId) => fetch(`${base}/skill-versions/${versionId}/trial-run`, {
    method: "POST", headers: headers(user), body: JSON.stringify({ versionId, sampleInput: JSON.stringify(sample) }),
  });
  const queue = async () => {
    const response = await submit(request);
    expect(response.status, await response.clone().text()).toBe(201);
    return (await response.json()).asyncTaskId as string;
  };
  const wrongDigest = (await submit({ ...request, approvals: { ...request.approvals, expectedSha256: "0".repeat(64) } })).status;
  const outsider = (await submit(request, "other")).status;
  expect({ wrongDigest, outsider }).toEqual({ wrongDigest: 404, outsider: 404 });

  let sandboxCalls = 0;
  let modelCalls = 0;
  const tick = (afterSandbox?: () => Promise<unknown>) => executeQueuedTrialRuns({
    store, objects, runs, syntheticTrialProject, projectSources: sources,
    model: { complete: async () => { modelCalls++; throw Error("Unexpected model fallback"); } },
    sandbox: { run: async call => {
      sandboxCalls++;
      expect(call.inputFiles?.find(file => file.name === "scripts/prepare.cjs")?.contentBase64).toBe(method?.contentBase64);
      const result = await executeScript(call);
      await afterSandbox?.();
      return result;
    } }, modelProvider: "", modelId: "", log: () => undefined,
  }, { orgId });
  const saved = (id: string) => store.findForActor({ orgId, actorId: actor.userId, id });
  const trialId = await queue();
  expect(await tick()).toBe(1);
  const row = await saved(trialId);
  expect(row, row?.failureStderr ?? "").toMatchObject({ status: "succeeded", artifacts: [{ name: "journal-review.json" }] });
  const bytes = await objects.get(row!.artifacts[0]!.objectKey);
  expect(bytes).not.toBeNull();
  const output = AuditJournalControlOutput.parse(JSON.parse(Buffer.from(bytes!).toString("utf8")));
  expect(output).toMatchObject({
    status: "pending-review", humanDecisionRequired: true,
    conclusions: [
      { entryId: "clean", status: "no-observed-exception", issues: [], approvalIds: ["independent"] },
      { entryId: "late-self", status: "exception", issues: ["self-approval", "approved-after-posting"], approvalIds: ["late"] },
      { entryId: "missing", status: "unknown", issues: ["missing-approval"], approvalIds: [] },
    ],
    approvalIdsWithoutPosting: ["orphan-review"],
  });
  expect(output.sources).toEqual({
    postings: { artifactId: postingFile.artifactId, versionId: postingFile.versionId, sha256: postingFile.contentHash },
    approvals: { artifactId: approvalFile.artifactId, versionId: approvalFile.versionId, sha256: approvalFile.contentHash },
  });

  const read = (user = actor.userId) => fetch(`${base}/skill-trial-runs/${trialId}`, { headers: headers(user) });
  const opened = await read();
  expect(opened.status).toBe(200);
  const readback = await opened.json();
  expect(JSON.parse(readback.trialRun.output)).toEqual(output);
  expect(await (await read()).json()).toEqual(readback);
  const otherRead = (await read("other")).status;
  expect(otherRead).toBe(404);
  await asApp(orgId, async client => {
    const deleted = await client.query("DELETE FROM project_memberships WHERE org_id=$1 AND project_id=$2 AND user_id=$3",
      [orgId, projectId, actor.userId]);
    expect(deleted.rowCount).toBe(1);
  });
  const revokedRead = (await read()).status;
  expect(revokedRead).toBe(404);
  await addProjectMember(orgId, projectId, actor.userId, "member", null);
  expect((await read()).status).toBe(200);

  const staleTrial = await queue();
  expect(await tick(() => upload({ ...approvals, entries: [] }, approvalFile.artifactId))).toBe(1);
  const stale = await saved(staleTrial);
  expect(stale).toMatchObject({ status: "failed", failureCode: "DEPENDENCY_UNAVAILABLE", artifacts: [] });
  expect(await objects.get(`skill-trial-runs/${staleTrial}/journal-review.json`)).toBeNull();
  const staleRead = (await read()).status;
  expect(staleRead).toBe(404);
  expect({ sandboxCalls, modelCalls }).toEqual({ sandboxCalls: 2, modelCalls: 0 });

  if (process.env.WORK_STACK_S086_JOURNAL_HTTP_EVIDENCE) {
    await writeFile(process.env.WORK_STACK_S086_JOURNAL_HTTP_EVIDENCE, JSON.stringify({
      semanticVersion: "0.6.0", versionId, methodDigest: method?.digest, trialId,
      output, artifactSha256: createHash("sha256").update(bytes!).digest("hex"),
      http: { opened: opened.status, otherRead, revokedRead, staleRead, wrongDigest, outsider },
      stale: { trialId: staleTrial, failureCode: stale?.failureCode, artifactCount: stale?.artifacts.length },
      sandboxCalls, modelCalls, formalQualification: null,
    }, null, 2) + "\n");
  }
}, 90_000);
