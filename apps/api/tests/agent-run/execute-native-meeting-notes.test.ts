import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, it, vi } from "vitest";
import type { PinnedSkillContent } from "../../src/application/agent-run/ports";
import type { DocumentSession } from "../../src/application/agent-run/standard-document-tools";
import type { NativeSessionTransport } from "../../src/application/agent-run/native-session-owner";
import { executeNativeMeetingNotes } from "../../src/infrastructure/agent-run/execute-native-meeting-notes";
import { createNativeMeetingNotesDispatch } from "../../src/infrastructure/agent-run/dispatch-native-meeting-notes";
import type { GetThreadDeps } from "../../src/application/chat/get-thread";
import type { resolveVisibility } from "../../src/application/chat/resolve-visibility";
import type { ToolAuthorityReader, ToolAuthoritySnapshot } from "../../src/application/agent-run/tool-execution-authority";
import { PgPublishedNativeSkillProducer } from "../../src/infrastructure/agent-run/pg-published-native-skill-producer";
import { PgNativeOutputStaging } from "../../src/infrastructure/agent-run/pg-native-output-staging";
import { toolArgumentsDigest } from "../../src/application/agent-run/tool-arguments-digest";
import type { NativeSessionOwner } from "../../src/application/agent-run/native-session-owner";
import type { ToolExecutionAuthority } from "../../src/application/agent-run/tool-execution-authority";
import type { DatabasePort, TenantSession } from "../../src/application/ports/database.port";
import type { AgentArtifactDeliverySource } from "../../src/application/files/agent-artifact-delivery-source";
import type { PermissionDecision } from "../../src/domain/identity/permission-decision";
import { sandboxOwnerKey } from "../../src/infrastructure/skill/sandbox-owner-key";
import { toOrgId } from "../../src/domain/org-id";

const skills = new URL("../../../../skills/", import.meta.url);
const require = createRequire(import.meta.url);
const { extract } = require(new URL("work-meeting-notes-revision-candidate/meeting-summary/scripts/extract.cjs", skills).pathname);
const { stableName, files } = JSON.parse(readFileSync(new URL("starter-packs/work-meeting-notes/0.2.0.json", skills), "utf8")).skills[0];
const versionId = "notes-v2";
const pin: PinnedSkillContent = { versionId, stableName, name: stableName, content: "",
  package: { skillId: "notes-package", versionId, files } };

const scope = { orgId: toOrgId("synthetic-org"), userId: "member", projectId: "project", threadId: "thread", runId: "run", attemptId: "attempt" };
const text = "CONDITIONAL D1 IF inventory sign-off | Prepare staging.\nCOMMIT D1 | I will prepare staging.";
const bytes = Buffer.from(text);
const hash = (value: Uint8Array) => createHash("sha256").update(value).digest("hex");
const source = { artifactId: "notes", versionId: "artifact-v1", sha256: hash(bytes) };
const request = { compatibility: "S006-project-notes-v1", projectId: scope.projectId, source: { versionId: source.versionId, sha256: source.sha256 } };
const input = { materialKind: "notes", text, source: { ...source, projectId: scope.projectId } };

function fixture() {
  const objects = new Map<string, Uint8Array>();
  const create = vi.fn<NativeSessionTransport["create"]>().mockResolvedValue({
    sessionId: "123e4567-e89b-42d3-a456-426614174001", token: "a".repeat(64), expiresAt: 100,
  });
  const destroy = vi.fn<NativeSessionTransport["destroy"]>().mockResolvedValue(undefined);
  const success = (executionId: string) => ({
    executionId, exitCode: 0, output: JSON.stringify(extract(input)), truncated: false, timedOut: false, cancelled: false,
  });
  const execute = vi.fn<DocumentSession["execute"]>().mockImplementation(async invocation => success(invocation.executionId));
  const authorizedVersions = vi.fn().mockResolvedValue([versionId]);
  const readCurrentBytes = vi.fn().mockResolvedValue({
    metadata: { artifactId: source.artifactId, versionId: source.versionId, contentHash: source.sha256 }, bytes,
  });
  const deps = {
    sources: { readCurrentBytes }, runs: { readPinnedSkills: vi.fn().mockResolvedValue([pin]) },
    objects: {
      putOnce: vi.fn(async (key: string, data: Uint8Array) => { objects.set(key, data); }),
      get: vi.fn(async (key: string) => objects.get(key) ?? null),
    },
    authorizedVersions, transport: { create, destroy }, bindExecution: () => ({ execute }),
  };
  return { deps, create, destroy, execute, success, authorizedVersions, readCurrentBytes, objects };
}

it("attests exact package only after fixed execution succeeds and its exact bytes and receipt are saved", async () => {
  const f = fixture();
  const receipt = await executeNativeMeetingNotes(f.deps, scope, request);
  const [packageFiles, inputs, ownerKey] = f.create.mock.calls[0]!;
  expect(packageFiles.map(file => file.path)).toContain("/skills/meeting-summary/scripts/extract.cjs");
  expect(inputs?.map(file => file.path)).toEqual(["/inputs/meeting-notes.json"]);
  expect(JSON.parse(Buffer.from(inputs![0]!.contentBase64, "base64").toString())).toEqual(input);
  expect(ownerKey).toBe(sandboxOwnerKey(scope.orgId, scope.userId));
  expect(f.execute.mock.calls[0]![0].command).not.toContain(text);
  expect(f.destroy).toHaveBeenCalledOnce();
  expect(receipt.execution).toMatchObject({ stage: "execution_succeeded", skillVersion: versionId, skillId: "notes-package" });
  const persisted = f.objects.get(receipt.output.objectKey)!;
  expect(hash(persisted)).toBe(receipt.output.sha256);
  expect(JSON.parse(Buffer.from(persisted).toString())).toEqual(extract(input));
  expect(JSON.parse(Buffer.from(f.objects.get(receipt.receiptKey)!).toString())).toEqual({
    scope, source: input.source, execution: receipt.execution, output: receipt.output,
  });
  expect(f.authorizedVersions).toHaveBeenCalledTimes(2);
});

it.each(["exit", "truncated", "timedOut", "cancelled", "wrongId", "wrongOutput"] as const)("does not attest failed execution %s", async problem => {
  const f = fixture();
  f.execute.mockImplementationOnce(async ({ executionId }) => ({
    ...f.success(executionId),
    ...(problem === "exit" ? { exitCode: 1 } : {}),
    ...(problem === "truncated" ? { truncated: true } : {}),
    ...(problem === "timedOut" ? { timedOut: true } : {}),
    ...(problem === "cancelled" ? { cancelled: true } : {}),
    ...(problem === "wrongId" ? { executionId: "123e4567-e89b-42d3-a456-426614174002" } : {}),
    ...(problem === "wrongOutput" ? { output: "{}" } : {}),
  }));
  await expect(executeNativeMeetingNotes(f.deps, scope, request)).rejects.toThrow();
  expect(f.destroy).toHaveBeenCalledOnce();
  expect(f.objects.size).toBe(0);
});

it("denies unauthorized, cross-project and unpinned requests before session creation", async () => {
  const f = fixture();
  f.authorizedVersions.mockResolvedValueOnce(null).mockResolvedValueOnce(["other-version"]);
  await expect(executeNativeMeetingNotes(f.deps, scope, { ...request, projectId: "other" })).rejects.toThrow();
  await expect(executeNativeMeetingNotes(f.deps, scope, request)).rejects.toThrow();
  await expect(executeNativeMeetingNotes(f.deps, scope, request)).rejects.toThrow();
  expect(f.create).not.toHaveBeenCalled();
});

it("rechecks permission and source after execution before recording the result", async () => {
  const f = fixture();
  f.authorizedVersions.mockResolvedValueOnce([versionId]).mockResolvedValueOnce(null);
  await expect(executeNativeMeetingNotes(f.deps, scope, request)).rejects.toThrow();
  const current = await f.readCurrentBytes();
  f.readCurrentBytes.mockResolvedValueOnce(current).mockRejectedValueOnce(new Error("source version changed"));
  await expect(executeNativeMeetingNotes(f.deps, scope, request)).rejects.toThrow();
  expect(f.destroy).toHaveBeenCalledTimes(2);
  expect(f.objects.size).toBe(0);
});

it("does not save a receipt if immutable output readback differs", async () => {
  const f = fixture();
  f.deps.objects.get.mockResolvedValueOnce(Buffer.from("wrong payload"));
  await expect(executeNativeMeetingNotes(f.deps, scope, request)).rejects.toThrow();
  expect(f.deps.objects.putOnce).toHaveBeenCalledOnce();
  expect([...f.objects.keys()].some(key => key.endsWith("/receipt.json"))).toBe(false);
});

async function publishedFixture() {
  const f = fixture();
  const receipt = await executeNativeMeetingNotes(f.deps, scope, request);
  const ref = { artifactId: "published", versionId: "published-v1", expectedSha256: receipt.output.sha256 };
  const version = {
    artifactId: ref.artifactId, versionId: ref.versionId, projectId: scope.projectId,
    objectKey: receipt.output.objectKey, mime: "application/json", sizeBytes: receipt.output.sizeBytes,
    contentHash: receipt.output.sha256, ingestionStatus: "STORED" as const,
  };
  const decision = { allowed: true } as PermissionDecision;
  const resolve = vi.fn<AgentArtifactDeliverySource["resolve"]>().mockResolvedValue({ version, decision });
  const readBytes = vi.fn<AgentArtifactDeliverySource["readBytes"]>().mockImplementation(async key => f.objects.get(key) ?? null);
  const query = vi.fn<TenantSession["query"]>().mockResolvedValue({ rows: [{ run_id: scope.runId }] });
  const withTenant: DatabasePort["withTenant"] = vi.fn(async (_org, callback) => callback({ query }));
  const db = { withTenant, withoutTenant: vi.fn(), close: vi.fn() };
  return { ...f, receipt, ref, version, decision, query, withTenant, resolve, readBytes,
    producer: new PgPublishedNativeSkillProducer(db, { resolve, readBytes }) };
}

it("binds an exact published artifact version to its executor receipt under existing delivery and tenant lineage", async () => {
  const f = await publishedFixture();
  expect(await f.producer.resolve(scope, f.ref)).toEqual({
    orgId: scope.orgId, projectId: scope.projectId, threadId: scope.threadId, runId: scope.runId,
    artifact: f.ref, execution: f.receipt.execution,
  });
  expect(f.withTenant).toHaveBeenCalledWith(scope.orgId, expect.any(Function));
  expect(f.query).toHaveBeenCalledWith(expect.stringContaining("m.author_id=$8"), [
    scope.orgId, f.ref.artifactId, f.ref.versionId, f.version.objectKey, f.version.sizeBytes,
    scope.threadId, scope.projectId, scope.userId, f.ref.expectedSha256,
  ]);
  expect(f.readBytes.mock.calls.map(([key]) => key)).toEqual([f.receipt.receiptKey, f.version.objectKey]);
  expect(f.resolve).toHaveBeenCalledTimes(2);
});

it("does not look up executor receipts for unapproved, ordinary, wrong-version or wrong-run artifacts", async () => {
  const f = await publishedFixture();
  f.resolve.mockResolvedValueOnce(null).mockResolvedValueOnce({
    decision: f.decision, version: { ...f.version, objectKey: "agent-run-outputs/run/notes.json" },
  });
  for (let i = 0; i < 2; i += 1) {
    await expect(f.producer.resolve(scope, f.ref)).rejects.toThrow("NATIVE_SKILL_PRODUCER_UNAVAILABLE");
  }
  await expect(f.producer.resolve(scope, { ...f.ref, versionId: "wrong-version" })).rejects.toThrow("NATIVE_SKILL_PRODUCER_UNAVAILABLE");
  expect(f.query).not.toHaveBeenCalled();
  f.query.mockResolvedValueOnce({ rows: [] });
  await expect(f.producer.resolve({ ...scope, threadId: "wrong-thread" }, f.ref)).rejects.toThrow("NATIVE_SKILL_PRODUCER_UNAVAILABLE");
  expect(f.readBytes).not.toHaveBeenCalled();
  f.query.mockResolvedValueOnce({ rows: [{ run_id: "wrong-run" }] });
  await expect(f.producer.resolve(scope, f.ref)).rejects.toThrow("NATIVE_SKILL_PRODUCER_UNAVAILABLE");
  expect(f.readBytes.mock.calls).toEqual([[f.receipt.receiptKey]]);
});

it("rejects changed published bytes and revoked access before returning provenance", async () => {
  const f = await publishedFixture();
  f.readBytes.mockResolvedValueOnce(f.objects.get(f.receipt.receiptKey)!).mockResolvedValueOnce(Buffer.from("different bytes"));
  await expect(f.producer.resolve(scope, f.ref)).rejects.toThrow("NATIVE_SKILL_PRODUCER_UNAVAILABLE");
  f.resolve.mockResolvedValueOnce({ decision: f.decision, version: f.version }).mockResolvedValueOnce(null);
  await expect(f.producer.resolve(scope, f.ref)).rejects.toThrow("NATIVE_SKILL_PRODUCER_UNAVAILABLE");
});

async function stagingFixture() {
  const f = fixture();
  const receipt = await executeNativeMeetingNotes(f.deps, scope, request);
  const context = { orgId: scope.orgId, parentRunId: scope.runId, attemptId: scope.attemptId, leaseEpoch: 4,
    bindingId: "binding", toolCallId: "approved-publish-call" };
  const check = vi.fn<ToolExecutionAuthority["check"]>().mockResolvedValue({ allowed: true });
  const resolve = vi.fn<NativeSessionOwner["resolve"]>().mockResolvedValue({} as Awaited<ReturnType<NativeSessionOwner["resolve"]>>);
  const files = vi.fn(() => { throw new Error("Executor staging must never read a model-controlled workspace"); });
  const run = { user_id: scope.userId, project_id: scope.projectId, thread_id: scope.threadId, skill_version_ids: [versionId] };
  const query = vi.fn<TenantSession["query"]>().mockImplementation(async sql => {
    if (sql.includes("AS user_id")) return { rows: [run] };
    if (sql.includes("count(*)")) return { rows: [{ count: "0", bytes: "0" }] };
    return { rows: [] };
  });
  const withTenant: DatabasePort["withTenant"] = vi.fn(async (_org, callback) => callback({ query }));
  const staging = new PgNativeOutputStaging(
    { withTenant, withoutTenant: vi.fn(), close: vi.fn() },
    { provision: vi.fn(), resolve, releaseForRun: vi.fn(), release: vi.fn() },
    { ...f.deps.objects, head: vi.fn() }, { check }, files,
  );
  f.deps.objects.get.mockClear();
  f.deps.objects.putOnce.mockClear();
  return { ...f, staging, receipt, context, check, resolve, run, query, files };
}

it("stages the trusted executor's original object under normal publish permission and active binding", async () => {
  const f = await stagingFixture();
  const result = await f.staging.stageProducedMeetingNotes(f.context, f.receipt.execution.toolCallId);
  expect(result).toMatchObject({ status: "staged", sha256: f.receipt.output.sha256, sizeBytes: f.receipt.output.sizeBytes });
  expect(f.check).toHaveBeenCalledWith({
    ...f.context, toolName: "wx_artifact_publish", toolArgs: expect.objectContaining({
      title: "meeting-notes-draft.json", idempotencyKey: `skill-s006:${f.receipt.execution.toolCallId}`,
    }),
  });
  expect(f.resolve).toHaveBeenCalledWith(f.context.bindingId, f.context);
  const insert = f.query.mock.calls.find(([sql]) => sql.startsWith("INSERT INTO native_output_staging"))!;
  expect(JSON.parse(insert[1]![6] as string)).toEqual({
    name: "meeting-notes-draft.json", mime: "application/json", sizeBytes: f.receipt.output.sizeBytes, objectKey: f.receipt.output.objectKey,
  });
  expect(f.files).not.toHaveBeenCalled();
  expect(f.deps.objects.putOnce).not.toHaveBeenCalled();
});

it("refuses denied report policy, other attempt, wrong actor and unpinned stage before persistence", async () => {
  const f = await stagingFixture();
  const execution = f.receipt.execution.toolCallId;
  f.check.mockResolvedValueOnce({ allowed: false, reason: "approval_required" });
  await expect(f.staging.stageProducedMeetingNotes(f.context, execution)).rejects.toThrow("native_output_authority_denied");
  f.check.mockResolvedValueOnce({ allowed: true, reportFile: {
    jobId: "123e4567-e89b-42d3-a456-426614174003", published: false,
    publication: { title: "report.pdf", workspacePath: "/workspace/report.pdf", mediaType: "application/pdf", idempotencyKey: "configured-report" },
  } });
  await expect(f.staging.stageProducedMeetingNotes(f.context, execution)).rejects.toThrow("native_output_authority_denied");
  expect(f.deps.objects.get).not.toHaveBeenCalled();
  await expect(f.staging.stageProducedMeetingNotes({ ...f.context, attemptId: "different" }, execution)).rejects.toThrow();
  f.run.user_id = "not-the-issuer";
  await expect(f.staging.stageProducedMeetingNotes(f.context, execution)).rejects.toThrow();
  f.run.user_id = scope.userId;
  f.run.skill_version_ids = [];
  await expect(f.staging.stageProducedMeetingNotes(f.context, execution)).rejects.toThrow("native_output_authority_denied");
  expect(f.query.mock.calls.some(([sql]) => sql.startsWith("INSERT INTO native_output_staging"))).toBe(false);
});

it("invalidates an idempotency collision that copied bytes to an unrelated staging key", async () => {
  const f = await stagingFixture();
  const executionId = f.receipt.execution.toolCallId;
  const input = { title: "meeting-notes-draft.json", workspacePath: "/workspace/meeting-notes-draft.json",
    mediaType: "application/json", idempotencyKey: `skill-s006:${executionId}` };
  const query = f.query.getMockImplementation()!;
  f.query.mockImplementation(async (sql, params) => sql.includes("args_digest")
    ? { rows: [{ id: "other-stage", args_digest: toolArgumentsDigest(input), sha256: f.receipt.output.sha256,
      file: { objectKey: "ordinary-staged-copy" } }] }
    : query(sql, params));
  await expect(f.staging.stageProducedMeetingNotes(f.context, executionId)).rejects.toThrow("native_output_idempotency_conflict");
});

function dispatchFixture() {
  const f = fixture();
  const context = { orgId: scope.orgId, parentRunId: scope.runId, attemptId: scope.attemptId,
    leaseEpoch: 4, bindingId: "binding", toolCallId: "approved-publish-call" };
  const current: ToolAuthoritySnapshot = {
    active: true, cancelRequested: false, leaseValid: true, attemptId: scope.attemptId,
    runtimeProfile: "native-v1", skillVersionIds: [versionId],
  };
  const readSnapshot = vi.fn().mockReturnValue(current);
  const withSnapshot: ToolAuthorityReader["withSnapshot"] = async (_input, consume) => consume(readSnapshot());
  const approval = { scope, requestSha256: toolArgumentsDigest(request), allowedVersionIds: [versionId] };
  const readOwnerAuthorization = vi.fn().mockResolvedValue(approval);
  const stage = vi.fn<PgNativeOutputStaging["stageProducedMeetingNotes"]>().mockResolvedValue({
    publishId: "123e4567-e89b-42d3-a456-426614174003", status: "staged", sha256: "a".repeat(64), sizeBytes: 42,
  });
  const runs = { ...f.deps.runs, findLocator: vi.fn().mockResolvedValue({ projectId: scope.projectId, threadId: scope.threadId }),
    findRequesterUserId: vi.fn().mockResolvedValue(scope.userId) };
  const visibility = vi.fn<typeof resolveVisibility>().mockResolvedValue({ kind: "allow" } as Awaited<ReturnType<typeof resolveVisibility>>);
  const dispatch = createNativeMeetingNotesDispatch("/run/synthetic.sock", {
    runs, sources: f.deps.sources, objects: f.deps.objects,
    authority: { withSnapshot }, visibility: {} as GetThreadDeps, readOwnerAuthorization,
    staging: { stageProducedMeetingNotes: stage },
  }, (_path, deps) => (actor, raw) => executeNativeMeetingNotes({ ...f.deps, ...deps }, actor, raw), visibility);
  return { ...f, context, current, readSnapshot, approval, readOwnerAuthorization, runs, stage, dispatch, visibility };
}

it("runs the trusted owner action and hands its actual execution identity to normal staging", async () => {
  const f = dispatchFixture();
  const stage = await f.dispatch(f.context, request);
  const execution = f.execute.mock.calls[0]![0].executionId;
  expect(stage.status).toBe("staged");
  expect(f.stage).toHaveBeenCalledWith(f.context, execution);
  expect(f.readOwnerAuthorization).toHaveBeenCalledTimes(4);
  expect(f.readOwnerAuthorization).toHaveBeenCalledWith(f.context);
});

it("denies absent owner action, altered material, mismatched requester, and missing pinned ability before execution", async () => {
  const f = dispatchFixture();
  f.readOwnerAuthorization.mockResolvedValueOnce(null);
  await expect(f.dispatch(f.context, request)).rejects.toThrow("NATIVE_MEETING_NOTES_DISPATCH_UNAVAILABLE");
  await expect(f.dispatch(f.context, { ...request, source: { ...request.source, versionId: "different" } }))
    .rejects.toThrow("NATIVE_MEETING_NOTES_DISPATCH_UNAVAILABLE");
  f.runs.findRequesterUserId.mockResolvedValueOnce("another-member");
  await expect(f.dispatch(f.context, request)).rejects.toThrow("NATIVE_MEETING_NOTES_DISPATCH_UNAVAILABLE");
  f.readSnapshot.mockReturnValueOnce({ ...f.current, skillVersionIds: [] });
  await expect(f.dispatch(f.context, request)).rejects.toThrow("NATIVE_MEETING_NOTES_DISPATCH_UNAVAILABLE");
  f.visibility.mockResolvedValueOnce({ kind: "not-found", decisionId: "decision" });
  await expect(f.dispatch(f.context, request)).rejects.toThrow("NATIVE_MEETING_NOTES_DISPATCH_UNAVAILABLE");
  expect(f.execute).not.toHaveBeenCalled();
  expect(f.stage).not.toHaveBeenCalled();
});

it("refuses staging when the existing run is cancelled after verified execution", async () => {
  const f = dispatchFixture();
  f.readSnapshot.mockReturnValueOnce(f.current).mockReturnValueOnce(f.current).mockReturnValueOnce(f.current)
    .mockReturnValueOnce({ ...f.current, cancelRequested: true });
  await expect(f.dispatch(f.context, request)).rejects.toThrow("NATIVE_MEETING_NOTES_DISPATCH_UNAVAILABLE");
  expect(f.execute).toHaveBeenCalledOnce();
  expect(f.stage).not.toHaveBeenCalled();
});
