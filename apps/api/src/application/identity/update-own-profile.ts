/**
 * `updateOwnProfile` (#638 delta; iter 1 added `displayName`, iter 2 added `avatarArtifactId`,
 * iter 4 added provenance writes)
 *
 * Iter 2: when `avatarArtifactId` is non-null, verifies it was issued for the **current user** by
 * `uploadOwnAvatar` (`AvatarRepository.findOwned`) -- not owned => `AVATAR_ARTIFACT_NOT_OWNED`,
 * never accepting arbitrary strings. Once verified, writes `credentials.avatar_artifact_id` +
 * `avatar_url`. `null` resets to default.
 *
 * Does not accept email changes -- email is part of login credentials, a more sensitive operation.
 *
 * Iter 4 (#638 independent review found none of the six write paths wrote provenance, leaving
 * `listOwnActivity` always empty): `displayName` and `avatarArtifactId` write separate events --
 * `profile-renamed` / `avatar-changed` -- rather than one event + `detail.op` (see the long comments
 * on those members in `packages/contracts/src/provenance.ts` and ADR-101's #638 addendum). Both
 * fields may be supplied in a single call (frontend does not do this today, but the contract allows
 * it), in which case **both events are written** -- they are two distinct changes, and merging them
 * would lose which field changed. Target uses the new `account` kind with the caller's own `userId`:
 * this is an account-field change, not org/project membership (`membership` is already taken).
 */
import type { OrgId } from "../../domain/org-id";
import type { CredentialRepository } from "../auth/ports";
import type { ProvenanceWriter } from "../provenance/ports";
import type { AvatarRepository } from "./avatar-ports";

export class UpdateOwnProfileError extends Error {
  constructor(readonly reasonCode: "INVALID_INPUT" | "AVATAR_ARTIFACT_NOT_OWNED") {
    super(reasonCode);
  }
}

export interface UpdateOwnProfileDeps {
  readonly credentials: CredentialRepository;
  readonly avatars: AvatarRepository;
  readonly provenance: ProvenanceWriter;
}

export interface UpdateOwnProfileInput {
  readonly userId: string;
  readonly orgId: OrgId;
  readonly displayName?: string;
  readonly avatarArtifactId?: string | null;
}

export interface UpdateOwnProfileOutput {
  readonly displayName: string;
  readonly avatarUrl: string | null;
}

export async function updateOwnProfile(
  deps: UpdateOwnProfileDeps,
  input: UpdateOwnProfileInput,
): Promise<UpdateOwnProfileOutput> {
  if (input.displayName === undefined && input.avatarArtifactId === undefined) {
    // Neither writable field was provided: nothing to update.
    throw new UpdateOwnProfileError("INVALID_INPUT");
  }

  let latest: { displayName: string; avatarUrl: string | null } | null = null;

  if (input.displayName !== undefined) {
    const row = await deps.credentials.updateDisplayName(input.userId, input.displayName);
    if (row === null) throw new UpdateOwnProfileError("INVALID_INPUT");
    latest = { displayName: row.displayName, avatarUrl: row.avatarUrl };

    await deps.provenance.append({
      orgId: input.orgId,
      type: "profile-renamed",
      actorId: input.userId,
      target: { kind: "account", id: input.userId },
      detail: { displayName: row.displayName },
    });
  }

  if (input.avatarArtifactId !== undefined) {
    if (input.avatarArtifactId === null) {
      const row = await deps.credentials.updateAvatar(input.userId, null, null);
      if (row === null) throw new UpdateOwnProfileError("INVALID_INPUT");
      latest = { displayName: row.displayName, avatarUrl: row.avatarUrl };

      await deps.provenance.append({
        orgId: input.orgId,
        type: "avatar-changed",
        actorId: input.userId,
        target: { kind: "account", id: input.userId },
        detail: { avatarArtifactId: null, cleared: true },
      });
    } else {
      const owned = await deps.avatars.findOwned(input.avatarArtifactId, input.userId);
      if (owned === null) throw new UpdateOwnProfileError("AVATAR_ARTIFACT_NOT_OWNED");
      const avatarUrl = `/identity/me/avatar/${owned.artifactId}`;
      const row = await deps.credentials.updateAvatar(input.userId, owned.artifactId, avatarUrl);
      if (row === null) throw new UpdateOwnProfileError("INVALID_INPUT");
      latest = { displayName: row.displayName, avatarUrl: row.avatarUrl };

      await deps.provenance.append({
        orgId: input.orgId,
        type: "avatar-changed",
        actorId: input.userId,
        target: { kind: "account", id: input.userId },
        detail: { avatarArtifactId: owned.artifactId, cleared: false },
      });
    }
  }

  // Theoretically unreachable: at least one branch executed (guaranteed by pre-validation), so latest must be assigned.
  if (latest === null) throw new UpdateOwnProfileError("INVALID_INPUT");
  return latest;
}
