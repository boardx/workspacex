import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { pinnedChatSandboxReceiptKey } from "../../src/application/agent-run/run-skill-script";
import type { ObjectStore } from "../../src/application/artifact/ports";
import { pinnedSandboxArtifactMetadata } from "../../src/infrastructure/files/pinned-sandbox-artifact-metadata";

const row = {
  producer_id: "producer", producer_owner: "producer-owner", object_key: "exact-object",
  filename: "notes.txt", mime: "text/plain", size_bytes: "5",
};
const bytes = Buffer.from("ready");
const hash = createHash("sha256").update(bytes).digest("hex");
const receipt = {
  kind: "pinned-chat-sandbox-output-v1", orgId: "org", userId: row.producer_owner, runId: row.producer_id,
  attemptId: "producer:1", sourceToolCallId: "call", skillStableName: "notes", skillVersionId: "notes-v1",
  packageSha256: hash, sourceOutputSha256: hash, executedScriptSha256: hash,
  artifact: { objectKey: row.object_key, name: row.filename, mime: row.mime, sizeBytes: 5, sha256: hash },
};

function store(receiptValue: unknown, actualBytes = bytes) {
  const files = new Map<string, Uint8Array>([
    [pinnedChatSandboxReceiptKey("org", row.producer_id, row.object_key), Buffer.from(JSON.stringify(receiptValue))],
    [row.object_key, actualBytes],
  ]);
  return { get: async (key: string) => files.get(key) ?? null } as ObjectStore;
}

describe("pinned sandbox artifact metadata", () => {
  it("binds verified successful bytes to an exact published attachment", async () => {
    await expect(pinnedSandboxArtifactMetadata(store(receipt), "org", row)).resolves.toEqual({
      object_key: row.object_key, mime: row.mime, size_bytes: row.size_bytes, sha256: hash,
      proofSha256: createHash("sha256").update(JSON.stringify(receipt)).digest("hex"),
    });
  });

  it("rejects a same-size byte substitution, different publication object, and producer mismatch", async () => {
    await expect(pinnedSandboxArtifactMetadata(store(receipt, Buffer.from("other")), "org", row)).resolves.toBeNull();
    await expect(pinnedSandboxArtifactMetadata(store(receipt), "org", { ...row, object_key: "another-object" })).resolves.toBeNull();
    await expect(pinnedSandboxArtifactMetadata(store(receipt), "org", { ...row, producer_owner: "another-owner" })).resolves.toBeNull();
  });

  it("rejects malformed pin or scope even if the attachment bytes are unchanged", async () => {
    await expect(pinnedSandboxArtifactMetadata(store({ ...receipt, orgId: "elsewhere" }), "org", row)).resolves.toBeNull();
    await expect(pinnedSandboxArtifactMetadata(store({ ...receipt, packageSha256: "unverified" }), "org", row)).resolves.toBeNull();
  });
});
