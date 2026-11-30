import { createHash } from "node:crypto";
import { limits } from "@repo/contracts/sandbox-session";
import type { ObjectStore } from "../../application/artifact/ports";
import { pinnedChatSandboxReceiptKey } from "../../application/agent-run/run-skill-script";

type PublishedSandboxArtifact = {
  readonly producer_id: string;
  readonly producer_owner: string;
  readonly object_key: string;
  readonly mime: string;
  readonly filename: string;
  readonly size_bytes: string;
};
const digest = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const isDigest = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
const isNonemptyString = (value: unknown): value is string => typeof value === "string" && value.length > 0;

/** Only use this with rows selected through the authorized published version and its attachment. */
export async function pinnedSandboxArtifactMetadata(objects: ObjectStore, orgId: string, row: PublishedSandboxArtifact) {
  const size = Number(row.size_bytes);
  if (!Number.isSafeInteger(size) || size < 0 || size > limits.maxFileBytes) return null;
  const encoded = await objects.get(pinnedChatSandboxReceiptKey(orgId, row.producer_id, row.object_key));
  if (!encoded || encoded.byteLength > 16_384) return null;
  let receipt;
  try { receipt = JSON.parse(Buffer.from(encoded).toString("utf8")); } catch { return null; }
  const artifact = receipt?.artifact;
  if (receipt?.kind !== "pinned-chat-sandbox-output-v1" || receipt.orgId !== orgId ||
      receipt.runId !== row.producer_id || receipt.userId !== row.producer_owner ||
      !isNonemptyString(receipt.attemptId) || !receipt.attemptId.startsWith(`${row.producer_id}:`) ||
      !isNonemptyString(receipt.sourceToolCallId) || !isNonemptyString(receipt.skillStableName) ||
      !isNonemptyString(receipt.skillVersionId) || !isDigest(receipt.packageSha256) ||
      !isDigest(receipt.sourceOutputSha256) || !isDigest(receipt.executedScriptSha256) ||
      artifact?.objectKey !== row.object_key || artifact.name !== row.filename ||
      artifact.mime !== row.mime || artifact.sizeBytes !== size || !isDigest(artifact.sha256)) return null;
  const bytes = await objects.get(row.object_key);
  if (!bytes || bytes.byteLength !== size || digest(bytes) !== artifact.sha256) return null;
  return { object_key: row.object_key, mime: row.mime, size_bytes: row.size_bytes, sha256: artifact.sha256, proofSha256: digest(encoded) };
}
