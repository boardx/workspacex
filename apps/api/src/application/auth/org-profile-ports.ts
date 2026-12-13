/**
 * `OrgProfileRepository` -- sole persistence port for the org-profile-membership delta (#363).
 *
 * Four operations share one port instead of four: all read/write the same `organizations` table
 * and its related tables (`org_memberships`/`org_invites`/`org_avatar_artifacts`), so splitting
 * into four ports would just duplicate the same `orgId` tenant lock four times (same reason as
 * `team-ports.ts` header).
 */
import type { OrgId } from "../../domain/org-id";

export interface OrgMemberListRow {
  readonly userId: string;
  readonly displayName: string;
  readonly email: string;
  readonly orgRole: string;
  readonly teamId: string | null;
  readonly joinedAt: string;
  /** Always `"active"` -- `org_memberships` currently has no "disabled but retained" state (OA11 ③). */
  readonly status: "active" | "suspended";
}

export interface OrgInviteListRow {
  readonly inviteId: string;
  readonly email: string;
  readonly status: string;
  /**
   * Inviter's display name (`credentials.display_name`), not the raw user ID --
   * the contract field stays `invitedBy: string` (no new field, minimal intrusion), populated via join.
   * Fallback: if the inviter's account is missing from `credentials` (no cascade delete guarantee),
   * fall back to the raw ID rather than dropping the entire row from the list.
   */
  readonly invitedBy: string;
  /**
   * Inviter's raw user ID (invite-link-and-reads delta ②). The "no new field" comment above no
   * longer holds as of the coord-main 2026-08-11 decision: the frontend needs to check "is the
   * current user the initiator" to eliminate the dead "Approve" button for initiators (I-4 self-approval
   * is always 403), which display names cannot reliably determine.
   */
  readonly invitedByUserId: string;
  readonly expiresAt: string;
}

export interface OrgProfile {
  readonly name: string;
  readonly description: string | null;
  readonly avatarArtifactId: string | null;
  readonly avatarUrl: string | null;
}

export interface UpdateOrganizationInput {
  readonly name?: string;
  readonly description?: string;
  /** `undefined` = unchanged; `null` = clear avatar; non-null = switch to this artifact. */
  readonly avatarArtifactId?: string | null;
}

export type UpdateOrganizationResult =
  | { readonly ok: true; readonly profile: OrgProfile }
  /** `avatarArtifactId` does not belong to this organization (nonexistent or belongs to another org). */
  | { readonly ok: false; readonly reason: "avatar-not-owned" };

export interface StoredOrgAvatar {
  readonly orgAvatarArtifactId: string;
  readonly avatarUrl: string;
}

export interface OrgProfileRepository {
  listMembers(orgId: OrgId): Promise<readonly OrgMemberListRow[]>;
  listInvites(orgId: OrgId): Promise<readonly OrgInviteListRow[]>;
  updateOrganization(orgId: OrgId, input: UpdateOrganizationInput): Promise<UpdateOrganizationResult>;
  /**
   * Persist to object storage + register ownership in `org_avatar_artifacts` (step 1; see the
   * two-step flow in the `uploadOrgAvatar` contract header). The caller has already completed
   * magic-byte validation -- this only handles DB and storage persistence.
   */
  storeAvatar(
    orgId: OrgId,
    actorId: string,
    bytes: Uint8Array,
    contentType: "image/png" | "image/jpeg" | "image/webp",
    sha256: string,
  ): Promise<StoredOrgAvatar>;
  /** Reads avatar bytes back for `GET /organizations/:orgId/avatar-file/:artifactId`. */
  readAvatarBytes(orgId: OrgId, avatarArtifactId: string): Promise<{ bytes: Uint8Array; contentType: string } | null>;
}

export const ORG_PROFILE_REPOSITORY = Symbol("OrgProfileRepository");
