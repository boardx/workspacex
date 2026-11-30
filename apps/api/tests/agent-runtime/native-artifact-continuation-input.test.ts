import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import type { ObjectStore } from "../../src/application/artifact/ports";
import type { ResolveVisibilityDeps } from "../../src/application/chat/resolve-visibility";
import type { AgentArtifactDeliverySource } from "../../src/application/files/agent-artifact-delivery-source";
import type { DatabasePort, TenantSession } from "../../src/application/ports/database.port";
import { toOrgId } from "../../src/domain/org-id";
import { PgNativeRunInputs } from "../../src/infrastructure/agent-run/pg-native-run-inputs";

const { resolveVisibility } = vi.hoisted(() => ({ resolveVisibility: vi.fn() }));
vi.mock("../../src/application/chat/resolve-visibility", () => ({ resolveVisibility }));

const orgId = toOrgId("org-native-artifact-fixture");
const context = { orgId, parentRunId: "consumer-run", attemptId: "consumer-run:1", leaseEpoch: 1 };
const bytes = Buffer.from('{"value":18}');
const hash = createHash("sha256").update(bytes).digest("hex");
const selection = {
  artifact_id: "artifact", thread_id: "thread-1", name: "selected.json", version_id: "version-1",
  attachment_id: "attachment-1", source_status: "succeeded",
};
const resolved = {
  version: {
    artifactId: "artifact", versionId: "version-1", projectId: "project-1", objectKey: "opaque-key",
    mime: "application/json", sizeBytes: bytes.length, contentHash: hash, ingestionStatus: "STORED",
  },
  decision: { allowed: true },
};

function fixture(overrides: { selected?: typeof selection | null; subtask?: boolean; grant?: boolean; wired?: boolean; humanInput?: boolean } = {}) {
  const query = vi.fn(async (sql: string) => {
    if (sql.includes("FROM subtask_runs")) return { rows: overrides.subtask ? [{ id: context.parentRunId }] : [] };
    if (sql.includes("FROM agent_runs r")) return { rows: [{
      thread_id: "thread-1", input_message_id: "human-message", author_id: "actual-member", body: "Use the selected version.",
    }] };
    if (sql.includes("FROM agent_run_artifact_context")) {
      return { rows: overrides.selected === null ? [] : [overrides.selected ?? selection] };
    }
    if (sql.includes("FROM chat_message_attachments")) return { rows: overrides.humanInput ? [{
      id: "human-attachment", filename: "selected.json", mime: "application/json", bytes: bytes.length,
      storage_ref: "human-key", message_id: "human-message", created_at: "2026-01-01T00:00:00Z",
    }] : [] };
    throw new Error("Unexpected SQL");
  });
  const db = {
    withTenant: async <T>(tenant: typeof orgId, fn: (session: TenantSession) => Promise<T>) => {
      expect(tenant).toBe(orgId);
      return fn({ query } as unknown as TenantSession);
    },
  } as DatabasePort;
  resolveVisibility.mockReset().mockResolvedValue({ kind: overrides.grant === false ? "deny" : "allow" });
  const visibility = { chat: { findThreadFacts: async () => ({ projectId: "project-1" }) } } as unknown as ResolveVisibilityDeps;
  const resolve = vi.fn().mockResolvedValue(resolved);
  const readBytes = vi.fn().mockResolvedValue(bytes);
  const artifacts = { resolve, readBytes } as AgentArtifactDeliverySource;
  const objects = {
    head: vi.fn().mockResolvedValue({ sizeBytes: bytes.length, mime: "application/json" }),
    get: vi.fn().mockResolvedValue(bytes),
    putOnce: vi.fn(),
  } as ObjectStore;
  const reader = new PgNativeRunInputs(db, objects, visibility, overrides.wired === false ? undefined : artifacts);
  return { query, resolve, readBytes, reader };
}

describe("Native session artifact continuation inputs", () => {
  it("mounts the exact ready artifact through the existing ACL as a read-only input", async () => {
    const { reader, query, resolve, readBytes } = fixture();
    const output = await reader.read(context);
    expect(query).toHaveBeenCalledWith(expect.stringContaining("FROM agent_run_artifact_context"), [orgId, "consumer-run"]);
    expect(resolve).toHaveBeenCalledTimes(2);
    expect(resolve).toHaveBeenCalledWith({ orgId, userId: "actual-member", versionId: "version-1", artifactId: "artifact" });
    expect(readBytes).toHaveBeenCalledOnce();
    expect(resolveVisibility).toHaveBeenCalledWith(expect.anything(), { orgId, userId: "actual-member", threadId: "thread-1", projectId: "project-1" });
    expect(output.owner).toEqual({ orgId, userId: "actual-member" });
    expect(output.manifest).toEqual([{
      attachmentId: "attachment-1", filename: "selected.json", path: expect.stringMatching(/^\/inputs\/[a-f0-9]{64}\/selected\.json$/),
      mediaType: "application/json", sizeBytes: bytes.length, digest: hash,
    }]);
    expect(output.files).toEqual([{ path: output.manifest[0]!.path, contentBase64: bytes.toString("base64") }]);
    expect(JSON.stringify(output)).not.toContain("opaque-key");
  });

  it("rejects foreign threads, unsuccessful source runs and missing run visibility before object access", async () => {
    for (const testCase of [
      fixture({ selected: { ...selection, thread_id: "thread-2" } }),
      fixture({ selected: { ...selection, source_status: "running" } }),
    ]) {
      await expect(testCase.reader.read(context)).rejects.toThrow("native_artifact_source_unavailable");
      expect(testCase.resolve).not.toHaveBeenCalled();
      expect(testCase.readBytes).not.toHaveBeenCalled();
    }
    const denied = fixture({ grant: false });
    await expect(denied.reader.read(context)).rejects.toThrow("native_input_scope_denied");
    expect(denied.resolve).not.toHaveBeenCalled();
  });

  it("rejects mismatched authorized locators, altered bytes, and authorization revoked during the read", async () => {
    for (const version of [{ ...resolved.version, versionId: "some-newer-version" }, { ...resolved.version, projectId: "other" }]) {
      const mismatch = fixture();
      mismatch.resolve.mockResolvedValue({ ...resolved, version });
      await expect(mismatch.reader.read(context)).rejects.toThrow("native_artifact_source_unavailable");
      expect(mismatch.readBytes).not.toHaveBeenCalled();
    }

    const altered = fixture();
    altered.readBytes.mockResolvedValue(Buffer.from('{"value":19}'));
    await expect(altered.reader.read(context)).rejects.toThrow("native_artifact_source_unavailable");

    const revoked = fixture();
    revoked.resolve.mockResolvedValueOnce(resolved).mockRejectedValueOnce(new Error("specific internal denial"));
    await expect(revoked.reader.read(context)).rejects.toThrow(/^native_artifact_source_unavailable$/);
    expect(revoked.resolve).toHaveBeenCalledTimes(2);
  });

  it("separates proof-bound mounts from identical bytes and refuses proof changes during authorization", async () => {
    const first = { ...resolved, sandboxExecutionProofSha256: "a".repeat(64) };
    const different = { ...resolved, sandboxExecutionProofSha256: "b".repeat(64) };
    const ordinary = await fixture().reader.read(context);
    const stable = fixture();
    stable.resolve.mockResolvedValue(first);
    const proofBound = await stable.reader.read(context);
    expect(proofBound.manifest[0]!.digest).toBe(ordinary.manifest[0]!.digest);
    expect(proofBound.manifest[0]!.path).not.toBe(ordinary.manifest[0]!.path);
    expect(JSON.stringify(proofBound)).not.toContain(first.sandboxExecutionProofSha256);

    for (const second of [resolved, different]) {
      const changed = fixture();
      changed.resolve.mockResolvedValueOnce(first).mockResolvedValueOnce(second);
      await expect(changed.reader.read(context)).rejects.toThrow(/^native_artifact_source_unavailable$/);
    }
  });

  it("keeps the selected version distinct from an already authorized human attachment with the same name", async () => {
    const { reader } = fixture({ humanInput: true });
    const { manifest, files } = await reader.read(context);
    expect(manifest.map(entry => [entry.attachmentId, entry.filename])).toEqual([
      ["human-attachment", "selected.json"], ["attachment-1", "selected.json"],
    ]);
    expect(files[0]!.path).not.toBe(files[1]!.path);
  });

  it("does not broaden subtask or attachment-only readers or mount an implicit unselected version", async () => {
    for (const f of [fixture({ subtask: true }), fixture({ selected: null }), fixture({ wired: false })]) {
      expect(await f.reader.read(context)).toMatchObject({ manifest: [], files: [] });
      expect(f.resolve).not.toHaveBeenCalled();
      expect(f.readBytes).not.toHaveBeenCalled();
    }
  });
});
