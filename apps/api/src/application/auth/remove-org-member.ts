/**
 * `RemoveOrgMember` (F11 / O-29 ②) -- orchestration.
 *
 * ⚠ **Opposite outcome from `UC-17.2` authorization withdrawal; must NOT share a code path**:
 * here is "disable access" -- revoke sessions + invalidate pending invites + release quota;
 * there is "delete data". This file **never touches** any row in artifacts / provenance /
 * credentials, which is how "preserve historical outputs and attribution" is implemented:
 * nothing needs to be preserved in a second place because nothing is deleted or rewritten in
 * the first place.
 */
import type { OrgId } from "../../domain/org-id";
import { OrgAdminError } from "./org-invite-errors";
import type { OrgMemberRepository } from "./org-member-ports";
import type { SessionTokenStore } from "./ports";

export interface RemoveOrgMemberDeps {
  readonly repo: OrgMemberRepository;
  readonly sessions: SessionTokenStore;
  readonly now?: () => Date;
}

export interface RemoveOrgMemberInput {
  readonly orgId: OrgId;
  readonly actorId: string;
  readonly actorOrgRole: string;
  readonly userId: string;
}

export interface RemoveOrgMemberOutput {
  readonly revokedSessions: number;
  readonly revokedInvites: number;
  readonly quotaReleased: number;
  /**
   * ⚠ **Always empty array** -- phase-01 has no task system yet (the task model in the
   * 04-agent / project bundle has not landed). Contract `KNOWN_CONTRACT_GAPS.OA10` records this:
   * an empty array is the **truth** ("there are no unfinished tasks to list" because the concept
   * of tasks does not exist yet), not a placeholder -- same handling as
   * `inviteOrgMember.quotaReserved` (F10) and `revokeInviteLinks.onsiteSessions` (F15).
   * Once the task system lands, replace this with a real query rather than treating it as
   * permanently empty.
   */
  readonly pendingTasks: readonly { readonly kind: string; readonly id: string; readonly label: string }[];
}

export async function removeOrgMember(
  deps: RemoveOrgMemberDeps,
  input: RemoveOrgMemberInput,
): Promise<RemoveOrgMemberOutput> {
  if (input.actorOrgRole !== "admin") throw new OrgAdminError("PROJECT_ROLE_INSUFFICIENT");

  // "Cannot remove self": usecases.md `pre` requires `userId !== actorId`. The contract `err`
  // has no dedicated code -- `removeOrgMember.err` only has `PROJECT_ROLE_INSUFFICIENT` /
  // `VERSION_CHANGED` / `AUTH_SERVICE_UNAVAILABLE` => reuse `PROJECT_ROLE_INSUFFICIENT`, the
  // closest existing code for "you lack permission to perform this action on this target",
  // rather than inventing a code not in the contract. Recorded in `KNOWN_CONTRACT_GAPS.OA10`.
  if (input.userId === input.actorId) throw new OrgAdminError("PROJECT_ROLE_INSUFFICIENT");

  const now = (deps.now ?? (() => new Date()))();

  // Step 1: single DB transaction -- delete member row (RETURNING checks if actually deleted) + invalidate pending invites.
  // Idempotent replay: when `removed = false`, the next two steps naturally return 0 (nothing new to do).
  const dbResult = await deps.repo.remove(input.orgId, input.userId);

  // Step 2: session revocation. Not part of the same DB transaction -- sessions live in Redis,
  // see file header and `org-member-ports.ts`. `revokeAllForUser` does not double-count already
  // revoked sessions, so idempotent replays naturally return 0 without extra branching here.
  const revokedSessions = await deps.sessions.revokeAllForUser(input.userId, now);

  return {
    revokedSessions,
    revokedInvites: dbResult.revokedInvites,
    // Released quota always equals whether a member row was actually deleted -- the quota ledger
    // is COUNT-based (see exhaustion check in `pg-org-invite-repository.ts`), so deleting one
    // member row naturally frees exactly one seat with no second ledger to decrement.
    quotaReleased: dbResult.removed ? 1 : 0,
    pendingTasks: [],
  };
}
