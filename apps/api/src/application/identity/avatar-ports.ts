/**
 * `AvatarRepository` -- sole persistence port for `user_avatars` (#638 delta, iteration 2).
 *
 * Kept separate from `CredentialRepository` rather than merged into it: `user_avatars` is the source of truth for
 * "which bytes were ever uploaded and who owns them" (every upload inserts a new row; old rows are never deleted --
 * clearing an avatar in `updateOwnProfile` only nulls `credentials.avatar_artifact_id` without deleting bytes from
 * object storage, see that method's comment), whereas `credentials.avatar_artifact_id`/`avatar_url` is merely a pointer
 * to "which one is currently active". Two tables, two repositories -- same split as F11 (`teams` vs `org_memberships`).
 */

export interface AvatarRow {
  readonly artifactId: string;
  readonly userId: string;
  readonly objectKey: string;
  readonly contentType: string;
  readonly sizeBytes: number;
  readonly sha256: string;
}

export interface AvatarRepository {
  /** Persist PG metadata (object-storage bytes are written first by the caller via `ObjectStore`; see `upload-own-avatar.ts`). */
  create(row: AvatarRow): Promise<void>;
  /** Used by `updateOwnProfile` to verify "does this `artifactId` belong to the current user". Returns `null` if not. */
  findOwned(artifactId: string, userId: string): Promise<AvatarRow | null>;

  /**
   * For the download route -- avatars are not confidential (like display names, shown to others throughout the product),
   * so downloads skip the "is this mine" ownership check and require a lookup unconstrained by `userId`.
   */
  findAnyById(artifactId: string): Promise<AvatarRow | null>;
}

export const AVATAR_REPOSITORY = Symbol("AvatarRepository");
