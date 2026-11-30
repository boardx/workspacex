import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, it, vi } from "vitest";
import { TaskGatesPrivateChatInput } from "@repo/contracts/task-gates-source-candidate";
import { StandardContextService } from "../../src/application/agent-run/standard-context-tools";
import type { ToolAuthoritySnapshot } from "../../src/application/agent-run/tool-execution-authority";
import type { PinnedSkillContent } from "../../src/application/agent-run/ports";
import type { IdentityRepository } from "../../src/application/identity/ports";
import type { SkillTrialRunStore, TrialRunRow } from "../../src/application/skill/trial-run-async-ports";
import { w002TrialComposition } from "../../src/application/work-content/w002-trial-composition";
import { deterministicWorkDispatch } from "../../src/application/work-content/deterministic-work-dispatch";
import { toOrgId } from "../../src/domain/org-id";

const require = createRequire(import.meta.url);
const root = new URL("../../../../skills/", import.meta.url);
const { extract } = require(new URL("work-meeting-notes-revision-candidate/meeting-summary/scripts/extract.cjs", root).pathname);
const { prepare } = require(new URL("work-task-gates-source-candidate/task-extraction/scripts/gate.cjs", root).pathname);
const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const orgId = toOrgId("org-w002");
const userId = "meeting-member";
const projectId = "project-w002";
const notesVersionId = "notes-v2";
const gatesVersionId = "gates-v3";
const scope = { orgId, userId, projectId, notesVersionId, gatesVersionId, authorizedVersionIds: [notesVersionId, gatesVersionId] };
const text = "CONDITIONAL D1 IF inventory sign-off | Prepare staging.\nCOMMIT D1 | I will prepare staging.";
const sourceBytes = Buffer.from(text);
const source = { projectId, artifactId: "meeting-notes", versionId: "artifact-v1", sha256: hash(sourceBytes) };
const notes = { compatibility: "S006-project-notes-v1", projectId, source: { versionId: source.versionId, sha256: source.sha256 } };
const notesRequest = { requestId: "123e4567-e89b-42d3-a456-426614174000", notes };
const gatesRequest = { requestId: "123e4567-e89b-42d3-a456-426614174001" };

function pinned(pack: string, versionId: string): PinnedSkillContent {
  const file = new URL(`starter-packs/${pack}/0.2.0.json`, root);
  const { stableName, files } = JSON.parse(readFileSync(file, "utf8")).skills[0];
  return { versionId, stableName, name: stableName, content: "",
    package: { skillId: `skill-${stableName}`, versionId, files } };
}
const versions = new Map([
  [notesVersionId, pinned("work-meeting-notes", notesVersionId)],
  [gatesVersionId, pinned("work-task-gates", gatesVersionId)],
]);

function fixture() {
  const rows = new Map<string, TrialRunRow>();
  const objects = new Map<string, Uint8Array>();
  const enqueue: SkillTrialRunStore["enqueue"] = vi.fn(async row => {
    rows.set(row.id, { ...row, status: "queued", output: null, durationMs: null, tokens: null, artifacts: [],
      failureCode: null, failureStderr: null, attempts: 0 });
  });
  const findForActor: SkillTrialRunStore["findForActor"] = vi.fn(async ({ id, actorId, orgId: tenant }) =>
    tenant === orgId && rows.get(id)?.actorId === actorId ? rows.get(id)! : null);
  const store = { enqueue, findForActor } as SkillTrialRunStore;
  const membership = vi.fn().mockResolvedValue({ orgRole: "consultant" });
  const kick = vi.fn();
  const readCurrentBytes = vi.fn().mockResolvedValue({
    metadata: { artifactId: source.artifactId, versionId: source.versionId, contentHash: source.sha256, sizeBytes: sourceBytes.byteLength },
    bytes: sourceBytes,
  });
  const deps = {
    store, objects: { get: async (key: string) => objects.get(key) ?? null },
    executor: { kick, tick: vi.fn() },
    sources: { readCurrentBytes },
    identities: { findOrgMembership: membership } as unknown as IdentityRepository,
    runs: { readPinnedSkills: async (_org: unknown, ids: readonly string[]) => ids.flatMap(id => versions.get(id) ?? []) },
  };
  function complete(id: string, filename: string, output: unknown) {
    const row = rows.get(id)!;
    const objectKey = `skill-trial-runs/${id}/${filename}`;
    const bytes = Buffer.from(JSON.stringify(output));
    rows.set(id, { ...row, status: "succeeded", artifacts: [{
      name: filename, objectKey, mime: "application/json", sizeBytes: bytes.byteLength,
    }] });
    objects.set(objectKey, bytes);
    return bytes;
  }
  return { deps, kick, enqueue, rows, membership, readCurrentBytes, complete };
}

it("submits both exact ordinary trials and validates the stored typed result and lineage", async () => {
  const f = fixture();
  const chain = w002TrialComposition(f.deps, scope);
  const upstream = await chain.submitNotes(notesRequest);
  expect(upstream.versionId).toBe(notesVersionId);
  const parsedNotes = extract({ materialKind: "notes", source, text });
  const notesBytes = f.complete(upstream.trialRunId, "meeting-notes-draft.json", parsedNotes);

  const downstream = await chain.submitGates({ ...gatesRequest, notesTrialId: upstream.trialRunId });
  expect(downstream).toMatchObject({ versionId: gatesVersionId, meetingReceipt: {
    trialRunId: upstream.trialRunId, versionId: notesVersionId, expectedSha256: hash(notesBytes),
  } });
  expect(JSON.parse(f.rows.get(downstream.trialRunId)!.sampleInput)).toEqual({
    compatibility: "S017-s006-draft-v1", projectId, meetingReceipt: downstream.meetingReceipt,
  });

  const resultBytes = f.complete(downstream.trialRunId, "task-gates-draft.json",
    prepare({ meetingReceipt: downstream.meetingReceipt, notes: parsedNotes }));
  const actual = await chain.readGates(downstream.trialRunId);
  expect(actual).toMatchObject({ status: "read", receipt: { expectedSha256: hash(resultBytes) },
    draft: { status: "pending-human-review", candidates: [{ requiresConfirmation: true, decisionGate: "awaiting-condition" }] } });
  expect(f.kick).toHaveBeenCalledTimes(2);
  expect(f.readCurrentBytes).toHaveBeenCalledWith(orgId, userId, projectId, { versionId: source.versionId, expectedSha256: source.sha256 });
});

it("reuses an exact persisted submission and re-kicks a queued row without duplicating it", async () => {
  const f = fixture();
  const chain = w002TrialComposition(f.deps, scope);
  const upstream = await chain.submitNotes(notesRequest);
  expect(await chain.submitNotes(notesRequest)).toEqual(upstream);
  expect(f.enqueue).toHaveBeenCalledOnce();
  expect(f.kick).toHaveBeenCalledTimes(2);
  const original = f.rows.get(upstream.trialRunId)!;
  f.rows.set(upstream.trialRunId, { ...original, sampleInput: "different queued source" });
  await expect(chain.submitNotes(notesRequest)).rejects.toThrow("W002_TRIAL_COMPOSITION_UNAVAILABLE");
});

it("refuses unmounted packages, foreign owners, uncompleted ancestry and stale sources before the next queue write", async () => {
  const f = fixture();
  await expect(w002TrialComposition(f.deps, { ...scope, authorizedVersionIds: [gatesVersionId] }).submitNotes(notesRequest))
    .rejects.toThrow("W002_TRIAL_COMPOSITION_UNAVAILABLE");
  const chain = w002TrialComposition(f.deps, scope);
  const upstream = await chain.submitNotes(notesRequest);
  const next = { ...gatesRequest, notesTrialId: upstream.trialRunId };
  await expect(chain.submitGates(next)).rejects.toThrow("W002_TRIAL_COMPOSITION_UNAVAILABLE");
  f.complete(upstream.trialRunId, "meeting-notes-draft.json", extract({ materialKind: "notes", source, text }));
  await expect(w002TrialComposition(f.deps, { ...scope, userId: "other-member" }).submitGates(next))
    .rejects.toThrow("W002_TRIAL_COMPOSITION_UNAVAILABLE");
  f.readCurrentBytes.mockRejectedValue(new Error("source stale"));
  await expect(chain.submitGates(next)).rejects.toThrow("W002_TRIAL_COMPOSITION_UNAVAILABLE");
  expect(f.enqueue).toHaveBeenCalledOnce();
});

it("rejects caller-supplied package/receipt arguments and rechecks membership even on replay", async () => {
  const f = fixture();
  const chain = w002TrialComposition(f.deps, scope);
  await expect(chain.submitNotes({ ...notesRequest, versionId: gatesVersionId })).rejects.toThrow("W002_TRIAL_COMPOSITION_UNAVAILABLE");
  await expect(chain.submitGates({ ...gatesRequest, notesTrialId: "some-id", meetingReceipt: {} }))
    .rejects.toThrow("W002_TRIAL_COMPOSITION_UNAVAILABLE");
  await chain.submitNotes(notesRequest);
  f.membership.mockResolvedValue(null);
  await expect(chain.submitNotes(notesRequest)).rejects.toThrow("W002_TRIAL_COMPOSITION_UNAVAILABLE");
  expect(f.enqueue).toHaveBeenCalledOnce();
});

it("recovers an equivalent concurrent submission after the store unique-key race", async () => {
  const f = fixture();
  const original = f.enqueue;
  const raced = vi.fn<SkillTrialRunStore["enqueue"]>(async row => {
    await original(row);
    throw Object.assign(new Error("same row committed by the other submitter"), { code: "23505" });
  });
  f.deps.store.enqueue = raced;
  const chain = w002TrialComposition(f.deps, scope);
  const receipt = await chain.submitNotes(notesRequest);
  expect(receipt).toEqual(await chain.submitNotes(notesRequest));
  expect(raced).toHaveBeenCalledOnce();
  expect(f.rows.size).toBe(1);
  expect(f.kick).toHaveBeenCalledTimes(2);
});

it("reopens durable state with a new coordinator and creates one successor after the exact producer finishes", async () => {
  const f = fixture();
  const open = () => w002TrialComposition(f.deps, scope);
  const checkpoint = await open().begin(notesRequest);
  expect(await open().begin(notesRequest)).toEqual(checkpoint);
  expect(await open().resume(checkpoint)).toEqual({
    status: "queued", stage: "notes", trialRunId: checkpoint.notesTrialId,
  });
  const noteRow = f.rows.get(checkpoint.notesTrialId)!;
  f.rows.set(noteRow.id, { ...noteRow, status: "running" });
  expect(await open().resume(checkpoint)).toEqual({
    status: "running", stage: "notes", trialRunId: checkpoint.notesTrialId,
  });
  expect(f.rows.size).toBe(1);

  const parsedNotes = extract({ materialKind: "notes", source, text });
  f.complete(checkpoint.notesTrialId, "meeting-notes-draft.json", parsedNotes);
  const queued = await open().resume(checkpoint);
  expect(queued).toMatchObject({ status: "queued", stage: "gates" });
  expect(await open().resume(checkpoint)).toEqual(queued);
  expect(f.rows.size).toBe(2);

  const gateRow = f.rows.get(queued.trialRunId)!;
  const { meetingReceipt } = JSON.parse(gateRow.sampleInput);
  f.complete(gateRow.id, "task-gates-draft.json", prepare({ meetingReceipt, notes: parsedNotes }));
  const reopened = await open().resume(checkpoint);
  expect(reopened).toMatchObject({
    status: "pending-human-review", stage: "gates", trialRunId: gateRow.id,
    result: { status: "read", draft: { meetingReceipt, status: "pending-human-review" } },
  });
  expect(await open().resume(checkpoint)).toEqual(reopened);
  expect(f.enqueue).toHaveBeenCalledTimes(2);
});

it("refuses modified checkpoints, changed exact pins, missing membership or stale source on reopen", async () => {
  const f = fixture();
  const chain = w002TrialComposition(f.deps, scope);
  const checkpoint = await chain.begin(notesRequest);
  const alternate = { ...scope, gatesVersionId: "new-gates-version", authorizedVersionIds: [notesVersionId, "new-gates-version"] };
  await expect(w002TrialComposition(f.deps, alternate).resume(checkpoint)).rejects.toThrow("W002_TRIAL_COMPOSITION_UNAVAILABLE");
  for (const raw of [
    { ...checkpoint, notesTrialId: "other-row" },
    { ...checkpoint, requestId: gatesRequest.requestId },
    { ...checkpoint, gatesVersionId },
  ]) {
    await expect(chain.resume(raw)).rejects.toThrow("W002_TRIAL_COMPOSITION_UNAVAILABLE");
  }
  f.membership.mockResolvedValueOnce(null);
  await expect(chain.resume(checkpoint)).rejects.toThrow("W002_TRIAL_COMPOSITION_UNAVAILABLE");
  f.readCurrentBytes.mockRejectedValueOnce(new Error("source stale"));
  await expect(chain.resume(checkpoint)).rejects.toThrow("W002_TRIAL_COMPOSITION_UNAVAILABLE");
  expect(f.enqueue).toHaveBeenCalledOnce();
});

it("does not retry failed stages or place a successor after producer failure", async () => {
  const f = fixture();
  const chain = w002TrialComposition(f.deps, scope);
  const checkpoint = await chain.begin(notesRequest);
  const noteRow = f.rows.get(checkpoint.notesTrialId)!;
  f.rows.set(noteRow.id, { ...noteRow, status: "failed" });
  expect(await chain.resume(checkpoint)).toEqual({
    status: "failed", stage: "notes", trialRunId: noteRow.id,
  });
  expect(f.rows.size).toBe(1);

  const downstream = fixture();
  const otherChain = w002TrialComposition(downstream.deps, scope);
  const otherCheckpoint = await otherChain.begin(notesRequest);
  downstream.complete(otherCheckpoint.notesTrialId, "meeting-notes-draft.json", extract({ materialKind: "notes", source, text }));
  const queued = await otherChain.resume(otherCheckpoint);
  const gateRow = downstream.rows.get(queued.trialRunId)!;
  downstream.rows.set(gateRow.id, { ...gateRow, status: "failed" });
  expect(await otherChain.resume(otherCheckpoint)).toEqual({
    status: "failed", stage: "gates", trialRunId: gateRow.id,
  });
  expect(downstream.rows.size).toBe(2);
  expect(downstream.kick).toHaveBeenCalledTimes(2);
});

function progressAccess(f: ReturnType<typeof fixture>, patch: Partial<ToolAuthoritySnapshot> = {}) {
  const snapshot: ToolAuthoritySnapshot = {
    active: true, leaseValid: true, cancelRequested: false, attemptId: "read-run:1",
    skillVersionIds: scope.authorizedVersionIds, allowedTools: ["wx_task_gates_draft_read"], ...patch,
  };
  const requestedSnapshot = vi.fn();
  const service = new StandardContextService(undefined as never, undefined as never, undefined as never,
    undefined, undefined, undefined, {
      sources: f.deps.sources, store: f.deps.store, runs: f.deps.runs, objects: f.deps.objects,
      authorityReader: { withSnapshot: async (context, read) => { requestedSnapshot(context); return read(snapshot); } },
    });
  const actor = { orgId, userId, projectId, threadId: "private-thread",
    modelRequestAccounting: { orgId, runId: "read-run", attemptId: "read-run:1", leaseEpoch: 1 } };
  return { service, requestedSnapshot, actor };
}

it("reports authorized W002 checkpoint progress through the existing private tool and never advances it", async () => {
  const f = fixture();
  const chain = w002TrialComposition(f.deps, scope);
  const checkpoint = await chain.begin(notesRequest);
  const { service, actor, requestedSnapshot } = progressAccess(f);
  const read = () => service.taskGatesDraft(actor, { progress: checkpoint }, true);
  expect(await read()).toEqual({ status: "progress", stage: "notes", state: "queued" });
  const readDraft = () => service.taskGatesDraft(actor, { progress: { ...checkpoint, includeDraft: true } }, true);
  expect(await readDraft()).toEqual({ status: "progress", stage: "notes", state: "queued" });
  expect(f.kick).toHaveBeenCalledTimes(1);
  expect(f.rows.size).toBe(1);

  const parsedNotes = extract({ materialKind: "notes", source, text });
  f.complete(checkpoint.notesTrialId, "meeting-notes-draft.json", parsedNotes);
  expect(await read()).toEqual({ status: "progress", stage: "gates", state: "not-queued" });
  expect(f.rows.size).toBe(1);
  expect(f.kick).toHaveBeenCalledTimes(1);

  const queued = await chain.resume(checkpoint);
  expect(await read()).toEqual({ status: "progress", stage: "gates", state: "queued" });
  const { meetingReceipt } = JSON.parse(f.rows.get(queued.trialRunId)!.sampleInput);
  const bytes = f.complete(queued.trialRunId, "task-gates-draft.json", prepare({ meetingReceipt, notes: parsedNotes }));
  expect(await read()).toEqual({ status: "progress", stage: "gates", state: "pending-human-review" });
  const exact = await service.taskGatesDraft(actor, {
    trialRunId: queued.trialRunId, versionId: gatesVersionId, expectedSha256: hash(bytes),
  }, true);
  expect(exact).toMatchObject({ status: "read", draft: { status: "pending-human-review", meetingReceipt } });
  expect(await readDraft()).toEqual(exact);
  expect(await service.taskGatesDraft({ ...actor, userId: "another-member" }, {
    progress: { ...checkpoint, includeDraft: true },
  }, true)).toEqual({ status: "unavailable" });
  f.readCurrentBytes.mockRejectedValueOnce(new Error("source changed"));
  expect(await readDraft()).toEqual({ status: "unavailable" });
  expect(f.enqueue).toHaveBeenCalledTimes(2);
  expect(f.kick).toHaveBeenCalledTimes(2);
  expect(requestedSnapshot).toHaveBeenCalledWith({
    orgId, parentRunId: "read-run", attemptId: "read-run:1", leaseEpoch: 1, toolName: "wx_task_gates_draft_read",
  });
});

it("rejects non-private callers, stale scopes, incompatible pins, stale notes, and mixed input", async () => {
  const f = fixture();
  const checkpoint = await w002TrialComposition(f.deps, scope).begin(notesRequest);
  const original = progressAccess(f);
  const read = (access: ReturnType<typeof progressAccess>, actor = access.actor, authorOnly = true) =>
    access.service.taskGatesDraft(actor, { progress: checkpoint }, authorOnly);
  expect(await read(original, original.actor, false)).toEqual({ status: "unavailable" });
  expect(original.requestedSnapshot).not.toHaveBeenCalled();
  expect(await read(original, { ...original.actor, userId: "other-author" })).toEqual({ status: "unavailable" });
  expect(await read(original, { ...original.actor, projectId: "other-project" })).toEqual({ status: "unavailable" });
  expect(await read(progressAccess(f, { attemptId: "old-attempt" }))).toEqual({ status: "unavailable" });
  expect(await read(progressAccess(f, { skillVersionIds: [notesVersionId] }))).toEqual({ status: "unavailable" });
  f.readCurrentBytes.mockRejectedValueOnce(new Error("source changed"));
  expect(await read(original)).toEqual({ status: "unavailable" });
  expect(TaskGatesPrivateChatInput.safeParse({ progress: checkpoint }).success).toBe(true);
  expect(TaskGatesPrivateChatInput.safeParse({ progress: checkpoint, versionId: gatesVersionId }).success).toBe(false);
  expect(TaskGatesPrivateChatInput.safeParse({}).success).toBe(false);
  expect(f.enqueue).toHaveBeenCalledTimes(1);
  expect(f.kick).toHaveBeenCalledTimes(1);
});

it("dispatches the fixed methods using current run permissions and returns two immutable output receipts", async () => {
  const f = fixture();
  const actor = { orgId, userId, projectId, runId: "approved-run" };
  const currentPermission = vi.fn().mockImplementation(async (run) => ({
    actor: run, allowedVersionIds: scope.authorizedVersionIds,
  }));
  const dispatch = deterministicWorkDispatch(f.deps, currentPermission);
  const started = await dispatch(actor, { method: "w002.begin", input: notesRequest });
  if (started.state !== "started") throw new Error("Expected start");
  const checkpoint = started.checkpoint;
  expect(checkpoint.requestId).toBe(notesRequest.requestId);
  await expect(dispatch({ ...actor, runId: "other-run" }, { method: "w002.resume", input: checkpoint }))
    .rejects.toThrow("DETERMINISTIC_WORK_UNAVAILABLE");
  const parsed = extract({ materialKind: "notes", source, text });
  const producer = f.complete(checkpoint.notesTrialId, "meeting-notes-draft.json", parsed);
  const next = await dispatch(actor, { method: "w002.resume", input: checkpoint });
  if (next.state !== "progress") throw new Error("Expected queued step");
  const { trialRunId } = next.result;
  const { meetingReceipt } = JSON.parse(f.rows.get(trialRunId)!.sampleInput);
  const consumer = f.complete(trialRunId, "task-gates-draft.json", prepare({ meetingReceipt, notes: parsed }));
  const finished = await dispatch(actor, { method: "w002.resume", input: checkpoint });
  expect(finished).toMatchObject({
    state: "pending-human-review", output: { status: "pending-human-review" },
    provenance: {
      runId: actor.runId,
      producer: { expectedSha256: hash(producer), versionId: notesVersionId, packageSha256: expect.stringMatching(/^[a-f0-9]{64}$/) },
      consumer: { expectedSha256: hash(consumer), versionId: gatesVersionId, packageSha256: expect.stringMatching(/^[a-f0-9]{64}$/) },
    },
  });
  if (finished.state !== "pending-human-review") throw new Error("Expected ready output");
  expect(Object.isFrozen(finished.provenance)).toBe(true);
  expect(Object.isFrozen(finished.provenance.producer)).toBe(true);
  expect(f.enqueue).toHaveBeenCalledTimes(2);
  currentPermission.mockResolvedValueOnce(null);
  await expect(dispatch(actor, { method: "w002.resume", input: checkpoint })).rejects.toThrow("DETERMINISTIC_WORK_UNAVAILABLE");
});

it("refuses unknown methods, request-supplied versions, permission scope mismatch and missing pins before queueing", async () => {
  const f = fixture();
  const actor = { orgId, userId, projectId, runId: "approved-run" };
  const currentPermission = vi.fn();
  const dispatch = deterministicWorkDispatch(f.deps, currentPermission);
  await expect(dispatch(actor, { method: "anything", input: {} })).rejects.toThrow("DETERMINISTIC_WORK_UNAVAILABLE");
  await expect(dispatch(actor, { method: "w002.begin", input: { ...notesRequest, versionId: "untrusted" } }))
    .rejects.toThrow("DETERMINISTIC_WORK_UNAVAILABLE");
  expect(currentPermission).not.toHaveBeenCalled();
  currentPermission.mockResolvedValueOnce({ actor: { ...actor, projectId: "different" }, allowedVersionIds: scope.authorizedVersionIds });
  await expect(dispatch(actor, { method: "w002.begin", input: notesRequest })).rejects.toThrow("DETERMINISTIC_WORK_UNAVAILABLE");
  currentPermission.mockResolvedValueOnce({ actor, allowedVersionIds: [gatesVersionId] });
  await expect(dispatch(actor, { method: "w002.begin", input: notesRequest })).rejects.toThrow("DETERMINISTIC_WORK_UNAVAILABLE");
  expect(f.enqueue).not.toHaveBeenCalled();
});

it("rejects a stored S017 draft that alters saved S006 commitments or omits their evidence rows", async () => {
  const f = fixture();
  const chain = w002TrialComposition(f.deps, scope);
  const upstream = await chain.submitNotes(notesRequest);
  const parsedNotes = extract({ materialKind: "notes", source, text });
  f.complete(upstream.trialRunId, "meeting-notes-draft.json", parsedNotes);
  const downstream = await chain.submitGates({ ...gatesRequest, notesTrialId: upstream.trialRunId });
  const draft = prepare({ meetingReceipt: downstream.meetingReceipt, notes: parsedNotes });
  const [candidate] = draft.candidates;
  f.complete(downstream.trialRunId, "task-gates-draft.json", draft);
  await expect(chain.readGates(downstream.trialRunId)).resolves.toMatchObject({ status: "read" });

  for (const invalid of [
    { ...draft, candidates: [{ ...candidate, deliverable: "Rewritten task" }] },
    { ...draft, candidates: [{ ...candidate, evidence: { ...candidate.evidence, quote: "Changed quote" } }] },
    { ...draft, candidates: [] },
  ]) {
    f.complete(downstream.trialRunId, "task-gates-draft.json", invalid);
    await expect(chain.readGates(downstream.trialRunId)).rejects.toThrow("W002_TRIAL_COMPOSITION_UNAVAILABLE");
  }
});
