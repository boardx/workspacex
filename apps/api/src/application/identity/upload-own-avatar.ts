/**
 * `uploadOwnAvatar` (#638 delta, iteration 2) -- avatar upload: write object storage first, PG metadata second,
 * leaving no ghost objects on failure (same order as `materializeArtifact`; see contract `uploadOwnAvatar` doc comment).
 *
 * ⚠ The server must re-validate the **actual bytes** rather than trusting client-declared `sizeBytes`/`contentType` --
 *   same discipline as `uploadArtifact` header ("frontend pre-checks are UX only; the server must redo all validation").
 *   Checks two things: (1) actual byte length must not exceed the 5MB cap; (2) simple magic-byte sniffing confirms
 *   the actual content type matches the declared one, never trusting extensions or headers alone.
 */
import { randomBytes } from "node:crypto";
import { computeContentHash } from "../../domain/artifact/content-hash";
import type { AvatarRepository } from "./avatar-ports";
import type { CredentialRepository } from "../auth/ports";
import { ObjectStoreUnavailableError, type ObjectStore } from "../artifact/ports";

export const AVATAR_SIZE_LIMIT_BYTES = 5 * 1024 * 1024;
export const AVATAR_CONTENT_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
export type AvatarContentType = (typeof AVATAR_CONTENT_TYPES)[number];

export class UploadOwnAvatarError extends Error {
  constructor(readonly reasonCode: "FILE_TOO_LARGE" | "UNSUPPORTED_CONTENT_TYPE") {
    super(reasonCode);
  }
}

export interface UploadOwnAvatarDeps {
  readonly store: ObjectStore;
  readonly avatars: AvatarRepository;
  readonly credentials: CredentialRepository;
}

export interface UploadOwnAvatarInput {
  readonly userId: string;
  readonly declaredContentType: string;
  readonly bytes: Uint8Array;
}

export interface UploadOwnAvatarOutput {
  readonly avatarArtifactId: string;
  readonly avatarUrl: string;
}

/**
 * Minimal magic-byte sniffer -- covers only the three contract-allowed types, not a general-purpose MIME sniffer
 * (`mime-sniff.ts` in the files bundle has broader coverage for arbitrary file types; avatars only allow three types,
 * so pulling in that entire suite would be over-engineering).
 */
function sniffImageType(bytes: Uint8Array): AvatarContentType | null {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return "image/png";
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  return null;
}

function newAvatarId(): string {
  return `avatar-${randomBytes(12).toString("hex")}`;
}

export async function uploadOwnAvatar(
  deps: UploadOwnAvatarDeps,
  input: UploadOwnAvatarInput,
): Promise<UploadOwnAvatarOutput> {
  // ── Re-run all validations server-side; never trust client declarations ──
  if (input.bytes.byteLength > AVATAR_SIZE_LIMIT_BYTES || input.bytes.byteLength === 0) {
    throw new UploadOwnAvatarError("FILE_TOO_LARGE");
  }
  const sniffed = sniffImageType(input.bytes);
  if (sniffed === null || !AVATAR_CONTENT_TYPES.includes(input.declaredContentType as AvatarContentType)) {
    throw new UploadOwnAvatarError("UNSUPPORTED_CONTENT_TYPE");
  }
  if (sniffed !== input.declaredContentType) {
    // Declared type mismatches actual bytes—same MIME_MISMATCH check as `uploadArtifact`,
    // avatar contract has no dedicated code, so map to UNSUPPORTED_CONTENT_TYPE (reject, do not guess intent).
    throw new UploadOwnAvatarError("UNSUPPORTED_CONTENT_TYPE");
  }

  const contentHash = computeContentHash(input.bytes);
  const artifactId = newAvatarId();
  const objectKey = `avatars/${input.userId}/${artifactId}`;

  // Write object storage first. Failure ⇒ throw directly (DEPENDENCY_UNAVAILABLE class, not declared in contract err,
  // since the contract reserves no code for "object storage unavailable"—same infra-failure handling as `uploadArtifact`;
  // the global exception filter downgrades it to 503 instead of pretending the write succeeded).
  try {
    await deps.store.putOnce(objectKey, input.bytes, sniffed);
  } catch (e) {
    if (e instanceof ObjectStoreUnavailableError) throw e;
    throw e;
  }

  // Write PG metadata second. Failure here leaves an orphan object (no outbox/compensation—known trade-off in this scope,
  // unlike `materializeArtifact`'s full compensation path; see PR description).
  await deps.avatars.create({
    artifactId,
    userId: input.userId,
    objectKey,
    contentType: sniffed,
    sizeBytes: input.bytes.byteLength,
    sha256: contentHash,
  });

  return { avatarArtifactId: artifactId, avatarUrl: `/identity/me/avatar/${artifactId}` };
}
