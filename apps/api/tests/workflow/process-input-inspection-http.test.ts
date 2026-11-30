import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { DecisionFramingInput } from "@repo/contracts/decision-framing-preview";
import { inspect, ProcessInspectionChatInput } from "@repo/contracts/process-input-inspection";
import { afterAll, beforeAll, expect, it } from "vitest";
import { ARTIFACT_REPOSITORY, OBJECT_STORE, type ArtifactRepository, type ObjectStore } from "../../src/application/artifact/ports";
import { DATABASE_PORT, type DatabasePort } from "../../src/application/ports/database.port";
import { PgProjectSourceReader } from "../../src/infrastructure/work-content/pg-project-source-reader";
import { verifyProjectQuote } from "../../src/application/work-content/verify-project-quote";
import { STANDARD_CONTEXT_SERVICE, type StandardContextService } from "../../src/application/agent-run/standard-context-tools";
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
  const prefix = "合成记录：";
  const quote = "Review: 09:00.";
  const observation = await materializeArtifact(files, {
    orgId, projectId: project, actorId: actor, source: "upload",
    title: "Synthetic declared event log", parts: { original: Buffer.from(`${prefix}${quote} Archive: 09:20.`) },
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
  const service = app.get<StandardContextService>(STANDARD_CONTEXT_SERVICE);
  const context = { orgId, userId: actor, projectId: project, threadId: "r74-thread" };
  const preview = ProcessInspectionChatInput.parse({
    ...payload, evidence: [...payload.evidence, { kind: "event-log", ref: `artifact-version:${observation.versionId}` }],
  });
  const missing = await service.processInputInspection(context, ProcessInspectionChatInput.parse(payload));
  expect(missing).toMatchObject({ status: "read", preview: { status: "blocked", evidence: "missing" } });
  const complete = await service.processInputInspection(context, preview);
  expect(complete).toMatchObject({
    status: "read",
    preview: { status: "blocked", evidence: "declared-unverified", blockedAt: "intake", nextReview: "confirm-owner-and-policy" },
  });
  if (complete.status !== "read") throw new Error("Expected a current preview");
  const recheck = { ...preview, expectedPreviewSha256: complete.preview.sha256 };
  expect(await service.processInputInspection(context, recheck)).toEqual(complete);
  expect(await service.processInputInspection({ ...context, projectId: otherProject }, recheck)).toEqual({ status: "unavailable" });
  expect(await service.processInputInspection({ ...context, userId: outsider }, recheck)).toEqual({ status: "unavailable" });
  const anotherMember = "r74-second-project-member";
  await addOrgMember(orgId, anotherMember, "consultant", null);
  await addProjectMember(orgId, project, anotherMember, "member", null);
  expect(await service.processInputInspection({ ...context, userId: anotherMember }, recheck)).toEqual({ status: "stale" });
  expect(await counts()).toEqual(before);

  const framing = DecisionFramingInput.parse({
    request: "Compare the two synthetic handoff options",
    evidence: [{ versionId: observation.versionId, expectedSha256: observation.contentHash }],
  });
  const decisionDraft = await service.decisionFraming(context, framing, true);
  expect(decisionDraft).toMatchObject({ status: "draft", draft: {
    evidenceReviewed: false, recommendation: "no-recommendation", distributionAllowed: false,
    evidence: { status: "unreviewed", refs: [{ versionId: observation.versionId, sha256: observation.contentHash }] },
  } });
  expect(await service.decisionFraming(context, framing, true)).toEqual(decisionDraft);
  const secondMemberDraft = await service.decisionFraming({ ...context, userId: anotherMember }, framing, true);
  expect(secondMemberDraft.status).toBe("draft");
  expect(secondMemberDraft).not.toEqual(decisionDraft);
  const decisionDenials = {
    shared: await service.decisionFraming(context, framing, false),
    outsider: await service.decisionFraming({ ...context, userId: outsider }, framing, true),
    differentProject: await service.decisionFraming({ ...context, projectId: otherProject }, framing, true),
    wrongSha: await service.decisionFraming(context, {
      ...framing, evidence: [{ versionId: observation.versionId, expectedSha256: "0".repeat(64) }],
    }, true),
  };
  for (const denial of Object.values(decisionDenials)) expect(denial).toEqual({ status: "unavailable" });

  const reader = new PgProjectSourceReader(app.get<DatabasePort>(DATABASE_PORT), files.store);
  const citation = {
    claim: { claimId: "claim-review-time", text: "The synthetic record gives a review time of 09:00." },
    evidenceId: "evidence-event",
    versionId: observation.versionId, expectedSha256: observation.contentHash, quote,
    anchor: {
      kind: "utf8-byte-range", start: Buffer.byteLength(prefix), end: Buffer.byteLength(prefix + quote),
    },
  };
  const verifiedQuote = await verifyProjectQuote(reader, context, citation);
  expect(verifiedQuote).toEqual({
    status: "verified-verbatim", claimId: citation.claim.claimId, evidenceId: citation.evidenceId,
    source: { versionId: observation.versionId, contentHash: observation.contentHash, anchor: citation.anchor },
  });
  const changedQuote = await verifyProjectQuote(reader, context, { ...citation, quote: "Review: 09:01." });
  expect(changedQuote).toEqual({ status: "quote-not-found" });
  const wrongAnchor = await verifyProjectQuote(reader, context, {
    ...citation, anchor: { ...citation.anchor, start: prefix.length },
  });
  expect(wrongAnchor).toEqual({ status: "quote-not-found" });
  const quoteDenied = await verifyProjectQuote(reader, { ...context, userId: outsider }, citation);
  expect(quoteDenied).toEqual({ status: "unavailable" });

  const newer = await materializeArtifact(files, {
    orgId, projectId: project, actorId: actor, source: "upload", artifactId: observation.artifactId,
    title: "Synthetic declared event log", parts: { original: Buffer.from("Review: 10:00. Archive: 10:25.") },
  });
  const stale = await service.processInputInspection(context, recheck);
  expect(stale).toEqual({ status: "stale" });
  const refreshedInput = { ...preview, evidence: [preview.evidence[0]!, { kind: "event-log" as const, ref: `artifact-version:${newer.versionId}` }] };
  expect(await service.processInputInspection(context, { ...refreshedInput, expectedPreviewSha256: complete.preview.sha256 })).toEqual({ status: "stale" });
  const refreshed = await service.processInputInspection(context, refreshedInput);
  expect(refreshed).toMatchObject({ status: "read", result: { sources: [expect.anything(), { versionId: newer.versionId, contentHash: newer.contentHash }] } });
  if (refreshed.status !== "read") throw new Error("Expected refreshed preview");
  expect(refreshed.preview.sha256).not.toBe(complete.preview.sha256);
  const staleDecision = await service.decisionFraming(context, framing, true);
  expect(staleDecision).toEqual({ status: "stale" });
  const currentDecision = await service.decisionFraming(context, {
    ...framing, evidence: [{ versionId: newer.versionId, expectedSha256: newer.contentHash }],
  }, true);
  expect(currentDecision).toMatchObject({ status: "draft", draft: {
    evidenceReviewed: false, evidence: { refs: [{ versionId: newer.versionId, sha256: newer.contentHash }] },
  } });
  const staleQuote = await verifyProjectQuote(reader, context, citation);
  expect(staleQuote).toEqual({ status: "stale" });
  const afterRevision = await counts();
  expect(afterRevision).toEqual({ versions: 3, workflows: 0, tasks: 0 });

  const evidence = process.env.WORK_STACK_R77_EVIDENCE ?? process.env.WORK_STACK_R76_EVIDENCE ?? process.env.WORK_STACK_R74_EVIDENCE ?? process.env.WORK_STACK_R72_EVIDENCE;
  if (evidence) {
    await writeFile(evidence, JSON.stringify({
      result, withObservation, denials, before, after, missing, complete, stale, refreshed, afterRevision, decisionDraft, decisionDenials, staleDecision, currentDecision,
      verifiedQuote, changedQuote, wrongAnchor, quoteDenied, staleQuote,
    }, null, 2) + "\n");
  }
}, 60_000);
