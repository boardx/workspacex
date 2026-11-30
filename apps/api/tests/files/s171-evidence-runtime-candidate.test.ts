import { createHash, randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { SyntheticEvidenceReviewInput, SyntheticEvidenceReviewOutput } from "@repo/contracts/evidence-review-candidate";
import { addOrgMember, addProjectMember, ensureDatabase, migrateOnce, resetOrgs, seedOrg } from "../support/db";
import { importWorkPack } from "../work-skill/support/catalog-fixture";
import { AGENT_RUN_STORE, type AgentRunStore, type ModelCallPort } from "../../src/application/agent-run/ports";
import { ARTIFACT_REPOSITORY, OBJECT_STORE, type ArtifactRepository, type ObjectStore } from "../../src/application/artifact/ports";
import { materializeArtifact } from "../../src/application/artifact/materialize-artifact";
import { DATABASE_PORT, type DatabasePort } from "../../src/application/ports/database.port";
import { executeQueuedTrialRuns } from "../../src/application/skill/execute-trial-run";
import { SKILL_TRIAL_RUN_STORE, type SkillTrialRunStore } from "../../src/application/skill/trial-run-async-ports";
import { verifyProjectQuote } from "../../src/application/work-content/verify-project-quote";
import { PgProjectSourceReader } from "../../src/infrastructure/work-content/pg-project-source-reader";
import { toOrgId } from "../../src/domain/org-id";
import { executeScript } from "../../../skill-sandbox/src/execute-script";

const orgId = toOrgId("r78-evidence-" + randomUUID());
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
  const imported = await importWorkPack(base, `admin:${orgId}`, "work-evidence-review", "0.1.0");
  expect(imported.versionIds).toHaveLength(1);
  [versionId] = imported.versionIds as [string];
}, 120_000);

afterAll(async () => {
  await app?.close();
  await resetOrgs(orgId);
});

it("executes the exact candidate on byte-verified synthetic records and persists bounded claim relations", async () => {
  const objects = app.get<ObjectStore>(OBJECT_STORE);
  const artifacts = app.get<ArtifactRepository>(ARTIFACT_REPOSITORY);
  const reader = new PgProjectSourceReader(app.get<DatabasePort>(DATABASE_PORT), objects);
  const dimensions = { metric: "processed", scope: "pilot", period: "week-01", unit: "items" };
  const claims = [18, 19, 20].map(value => ({ ...dimensions, claimId: `claim-${value}`, value }));
  const observations = [];
  for (const [index, claim] of claims.entries()) {
    const scope = index === 2 ? "another-group" : dimensions.scope;
    const quote = `metric=processed; scope=${scope}; period=week-01; unit=items; value=18`;
    const file = await materializeArtifact({ store: objects, repo: artifacts, ids: { next: () => randomUUID() } }, {
      orgId, projectId, actorId: actor.userId, source: "upload", title: "Synthetic observations",
      parts: { original: Buffer.from(quote) },
    });
    const request = {
      claim: { claimId: claim.claimId, text: `The test value was ${claim.value}.` },
      evidenceId: `source-${index}`, quote, versionId: file.versionId, expectedSha256: file.contentHash,
      anchor: { kind: "utf8-byte-range", start: 0, end: Buffer.byteLength(quote) },
    };
    expect(await verifyProjectQuote(reader, { ...actor, userId: "other" }, request)).toEqual({ status: "unavailable" });
    const verified = await verifyProjectQuote(reader, actor, request);
    expect(verified.status).toBe("verified-verbatim");
    if (verified.status !== "verified-verbatim") throw new Error("Citation verification failed");
    observations.push({ ...verified, quote });
  }
  const input = SyntheticEvidenceReviewInput.parse({
    syntheticOnly: true, claims, observations: observations.map(({ status: _, ...evidence }) => evidence),
  });
  const run = await fetch(`${base}/skill-versions/${versionId}/trial-run`, {
    method: "POST", headers: headers(actor.userId), body: JSON.stringify({ versionId, sampleInput: JSON.stringify(input) }),
  });
  expect(run.status, await run.clone().text()).toBe(201);
  const { asyncTaskId } = await run.json();
  const runs = app.get<AgentRunStore>(AGENT_RUN_STORE);
  const store = app.get<SkillTrialRunStore>(SKILL_TRIAL_RUN_STORE);
  const [loaded] = await runs.readPinnedSkills(orgId, [versionId]);
  expect(loaded?.content).toContain("version: 1.0.1");
  const method = loaded?.package?.files.find(file => file.path === "scripts/review.cjs");
  expect(method).toBeDefined();

  const script = [
    "const fs = require('node:fs'), path = require('node:path');",
    "const method = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/review.cjs'));",
    `const result = method.review(${JSON.stringify(input)});`,
    "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'comparison.json'), JSON.stringify(result));",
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
  expect(called).toBe(1);
  const saved = await store.findForActor({ orgId, actorId: actor.userId, id: asyncTaskId });
  expect(saved?.status, saved?.failureStderr ?? "").toBe("succeeded");
  expect(saved?.versionId).toBe(versionId);
  expect(saved?.artifacts).toHaveLength(1);
  const bytes = await objects.get(saved!.artifacts[0]!.objectKey);
  expect(bytes).toBeTruthy();
  const output = SyntheticEvidenceReviewOutput.parse(JSON.parse(Buffer.from(bytes!).toString("utf8")));
  expect(output.claims.map(claim => claim.links[0]?.relation)).toEqual(["supports", "contradicts", "irrelevant"]);
  expect(output.claims.every(claim => claim.certainty === "insufficient" && claim.allowedAssertion === "omit")).toBe(true);
  expect(output.claims.map(claim => claim.links[0]?.source)).toEqual(input.observations.map(item => item.source));
  const read = (user: string) => fetch(`${base}/skill-trial-runs/${asyncTaskId}`, { headers: headers(user) });
  const persisted = await read(actor.userId);
  expect(persisted.status).toBe(200);
  const readback = await persisted.json();
  expect(await (await read(actor.userId)).json()).toEqual(readback);
  expect((await read("other")).status).toBe(404);

  if (process.env.WORK_STACK_R78_EVIDENCE) {
    await writeFile(process.env.WORK_STACK_R78_EVIDENCE, JSON.stringify({
      versionId, methodDigest: method?.digest, asyncTaskId, output, readback,
      sha256: createHash("sha256").update(bytes!).digest("hex"),
    }, null, 2) + "\n");
  }
}, 60_000);
