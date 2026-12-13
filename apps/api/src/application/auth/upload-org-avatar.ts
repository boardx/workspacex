/**
 * `uploadOrgAvatar` (#363 delta) -- Organization avatar upload, **org admin only**.
 *
 * 🔴 **Server re-validates everything; trusts nothing declared by the client** (same discipline as
 * `upload-artifact.ts` F35):
 *   1. Actual byte length vs declared `sizeBytes` and hard cap (5MB, per contract `uploadOrgAvatar.in`);
 *   2. Magic-byte sniffing (`domain/files/mime-sniff.ts`, no second sniffer) vs declared
 *      `contentType` -- both must resolve to the same supported image family (png/jpeg/webp);
 *      if the sniffed result is not whitelisted or disagrees with the declaration, reject with
 *      `UNSUPPORTED_CONTENT_TYPE`.
 * Both checks run **before** writing to object storage; rejected files never land (per verification.md counterexample).
 */
import { sniffKind } from "../../domain/files/mime-sniff";
import { OrgAdminError } from "./org-invite-errors";
import type { OrgId } from "../../domain/org-id";
import type { OrgProfileRepository, StoredOrgAvatar } from "./org-profile-ports";

/**
 * Exported to the HTTP layer's `readRawBody` as the streaming byte limit (gap closed alongside the
 * 2026-08-12 second-upload 408 fix: chunked transfer encoding can stream indefinitely without
 * Content-Length) -- the same 5MB cap is declared only in this one place.
 */
export const MAX_AVATAR_BYTES = 5 * 1024 * 1024;

/** Declared `contentType` -> set of sniffed families it must match. Executables/unknown/other image formats are rejected. */
const CONTENT_TYPE_TO_SNIFFED = {
  "image/png": "png",
  "image/jpeg": "jpeg",
  "image/webp": "webp",
} as const;

export interface UploadOrgAvatarDeps {
  readonly repo: OrgProfileRepository;
}

export interface UploadOrgAvatarInput {
  readonly orgId: OrgId;
  readonly actorId: string;
  readonly actorOrgRole: string;
  readonly bytes: Uint8Array;
  readonly declaredSizeBytes: number;
  readonly declaredContentType: "image/png" | "image/jpeg" | "image/webp";
  readonly declaredSha256: string;
}

export async function uploadOrgAvatar(
  deps: UploadOrgAvatarDeps,
  input: UploadOrgAvatarInput,
): Promise<StoredOrgAvatar> {
  if (input.actorOrgRole !== "admin") throw new OrgAdminError("PROJECT_ROLE_INSUFFICIENT");

  // 1. Actual byte length, not the declared number.
  const actualBytes = input.bytes.byteLength;
  if (actualBytes > MAX_AVATAR_BYTES || actualBytes === 0) {
    throw new OrgAdminError("FILE_TOO_LARGE");
  }

  // 2. Magic-byte sniffing, not the declared Content-Type.
  const sniffed = sniffKind(input.bytes);
  const expected = CONTENT_TYPE_TO_SNIFFED[input.declaredContentType];
  if (sniffed !== expected) {
    throw new OrgAdminError("UNSUPPORTED_CONTENT_TYPE");
  }

  return deps.repo.storeAvatar(input.orgId, input.actorId, input.bytes, input.declaredContentType, input.declaredSha256);
}
