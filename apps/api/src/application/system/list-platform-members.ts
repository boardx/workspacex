/**
 * `listPlatformMembers` (member-role-management delta, platform-level) -- Roster read.
 *
 * Authorization (platform operator access: platform superuser or platform admin) is enforced at the
 * interface layer by `PlatformOperatorGuard` before reaching here; not repeated in this file. The
 * only processing is tagging each row with two flags:
 *   - `platformSuperuser` -- allowlist passed in by the caller (controller, the single place reading
 *     env); here we only call the domain pure predicate `isPlatformSuperuserEmail`, the same function
 *     used by the guard.
 *   - `platformAdmin` -- persisted role, checked against the `adminUserIds` set passed in by the
 *     caller (fetched in one batch; see `PlatformAdminRepository.listAdminUserIds`, never per-row).
 */
import { isPlatformSuperuserEmail } from "../../domain/system/platform-superuser";
import type { PlatformMemberListRow, PlatformMemberRepository } from "./platform-member-ports";

export interface ListPlatformMembersDeps {
  readonly repo: PlatformMemberRepository;
}

export interface ListPlatformMembersInput {
  readonly superuserWhitelist: readonly string[];
  readonly adminUserIds: ReadonlySet<string>;
}

export type PlatformMemberView = PlatformMemberListRow & {
  readonly platformSuperuser: boolean;
  readonly platformAdmin: boolean;
};

export interface ListPlatformMembersOutput {
  readonly members: readonly PlatformMemberView[];
}

export async function listPlatformMembers(
  deps: ListPlatformMembersDeps,
  input: ListPlatformMembersInput,
): Promise<ListPlatformMembersOutput> {
  const rows = await deps.repo.listAll();
  return {
    members: rows.map((r) => ({
      ...r,
      platformSuperuser: isPlatformSuperuserEmail(r.email, input.superuserWhitelist),
      platformAdmin: input.adminUserIds.has(r.userId),
    })),
  };
}
