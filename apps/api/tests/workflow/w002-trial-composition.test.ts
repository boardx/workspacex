import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, it, vi } from "vitest";
import type { PinnedSkillContent } from "../../src/application/agent-run/ports";
import type { IdentityRepository } from "../../src/application/identity/ports";
import type { SkillTrialRunStore, TrialRunRow } from "../../src/application/skill/trial-run-async-ports";
import { w002TrialComposition } from "../../src/application/work-content/w002-trial-composition";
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
