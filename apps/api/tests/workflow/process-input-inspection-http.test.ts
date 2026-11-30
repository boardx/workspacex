import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { inspect } from "@repo/contracts/process-input-inspection";
import { afterAll, beforeAll, expect, it } from "vitest";
import { ARTIFACT_REPOSITORY, OBJECT_STORE, type ArtifactRepository, type ObjectStore } from "../../src/application/artifact/ports";
import { materializeArtifact } from "../../src/application/artifact/materialize-artifact";
import { toOrgId } from "../../src/domain/org-id";
import { addOrgMember, addProjectMember, asApp, asOwner, ensureDatabase, migrateOnce, resetOrgs, seedOrg } from "../support/db";

const orgId = toOrgId("r72-process-inspection");
const project = "r72-process-project";
const otherProject = "r72-process-other-project";
const actor = "r72-member";
const outsider = "r72-outsider";
let app: Awaited<ReturnType<typeof import("../../src/main")["createApp"]>>;
let base: string;

beforeAll(async () => {
  await ensureDatabase();
  await migrateOnce();
  await seedOrg({ orgId, projectId: project });
  await asOwner(async client => {
    await client.query(
      "INSERT INTO projects (id, org_id, name, kind) VALUES ($1, $2, 'Other process project', 'workshop')",
      [otherProject, orgId],
    );
    await client.query("INSERT INTO workshops (id, org_id) VALUES ($1, $2)", [otherProject, orgId]);
  });
  await addOrgMember(orgId, actor, "consultant", null);
  await addOrgMember(orgId, outsider, "consultant", null);
  await addProjectMember(orgId, project, actor, "member", null);
  await addProjectMember(orgId, otherProject, actor, "member", null);
  Object.assign(process.env, { KERNEL_ALLOW_TEST_PRINCIPAL: "1", KERNEL_QUIET: "1" });
  app = await (await import("../../src/main")).createApp();
  await app.listen(0, "127.0.0.1");
  base = await app.getUrl();
}, 120_000);

afterAll(async () => {
  await app?.close();
  await resetOrgs(orgId);
});

it("returns a real project source inspection and rejects an unauthorized or different project", async () => {
  const files = {
    repo: app.get<ArtifactRepository>(ARTIFACT_REPOSITORY),
    store: app.get<ObjectStore>(OBJECT_STORE),
    ids: { next: () => randomUUID() },
  };
  const source = await materializeArtifact(files, {
    orgId, projectId: project, actorId: actor, source: "upload",
    title: "Synthetic process policy", parts: { original: Buffer.from("Review the item, then archive it.") },
  });
  const observation = await materializeArtifact(files, {
    orgId, projectId: project, actorId: actor, source: "upload",
    title: "Synthetic declared event log", parts: { original: Buffer.from("Review: 09:00. Archive: 09:20.") },
  });
  const payload = {
    mode: "diagnose_and_plan", processKey: "review", processName: "Review",
    processOwnerRole: "declared-owner", policyRef: "declared-policy",
    locale: "en-US", timeZone: "UTC", trigger: { reason: "periodic-review", problemStatement: "Slow handoff" },
    evidence: [{ kind: "policy-doc", ref: `artifact-version:${source.versionId}` }],
  };
  const request = (id: string, user: string, input: unknown = payload) =>
    fetch(base + inspect.path.replace(":projectId", id), {
      method: inspect.method,
      headers: { "content-type": "application/json", "x-kernel-test-principal": `${user}:${orgId}` },
      body: JSON.stringify(input),
    });
  const counts = () => asApp(orgId, async c => (await c.query(
    "SELECT (SELECT count(*)::int FROM artifact_versions WHERE org_id=$1) AS versions,(SELECT count(*)::int FROM workflow_instances WHERE org_id=$1) AS workflows,(SELECT count(*)::int FROM tasks WHERE org_id=$1) AS tasks",
    [orgId],
  )).rows[0]);
  const before = await counts();
  const response = await request(project, actor);
  expect(response.status, await response.clone().text()).toBe(200);
  const result = inspect.out.parse(await response.json());
  expect(result.sources).toEqual([expect.objectContaining({ versionId: source.versionId, contentHash: source.contentHash })]);
  expect(result.issues).toContain("NO_OBSERVATIONAL_SOURCE_DECLARED");
  expect(await (await request(project, actor)).json()).toEqual(result);

  const expanded = await request(project, actor, {
    ...payload, evidence: [...payload.evidence, { kind: "event-log", ref: `artifact-version:${observation.versionId}` }],
  });
  expect(expanded.status, await expanded.clone().text()).toBe(200);
  const withObservation = inspect.out.parse(await expanded.json());
  expect(withObservation.sources.map(item => item.versionId)).toEqual([source.versionId, observation.versionId]);
  expect(withObservation.issues).not.toContain("NO_OBSERVATIONAL_SOURCE_DECLARED");
  expect(withObservation.observationVerified).toBe(false);

  const denials = [];
  for (const [name, response] of [
    ["project outsider", await request(project, outsider)],
    ["same member, different project", await request(otherProject, actor)],
    ["unknown version", await request(project, actor, { ...payload, evidence: [{ kind: "policy-doc", ref: "artifact-version:missing" }] })],
    ["outsider with empty evidence", await request(project, outsider, { ...payload, evidence: [] })],
  ] as const) {
    expect(response.status, name).toBe(404);
    const body = await response.json();
    expect(body).toEqual({ error: "not_found", traceId: expect.any(String) });
    expect(JSON.stringify(body)).not.toContain(source.versionId);
    denials.push({ name, status: response.status, body });
  }
  const after = await counts();
  expect(after).toEqual(before);
  expect(after).toMatchObject({ versions: 2, workflows: 0, tasks: 0 });
  if (process.env.WORK_STACK_R72_EVIDENCE) {
    await writeFile(process.env.WORK_STACK_R72_EVIDENCE, JSON.stringify({ result, withObservation, denials, before, after }, null, 2) + "\n");
  }
}, 60_000);
