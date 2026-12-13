/**
 * `revokePlatformAdmin` (platform-admin-role delta) -- revoke an account's platform admin role.
 * Authorization is the same as `grant-platform-admin.ts` (two guard layers; only true superusers
 * can reach here). Returns `MEMBER_NOT_FOUND` if the target account does not exist (symmetric with
 * grant); succeeds idempotently if the account exists but is not a platform admin.
 */
import type { CredentialRepository } from "../auth/ports";
import type { PlatformAdminRepository } from "./platform-admin-ports";
import { PlatformMembersError } from "./platform-members-errors";

export interface RevokePlatformAdminDeps {
  readonly credentials: CredentialRepository;
  readonly platformAdmins: PlatformAdminRepository;
}

export interface RevokePlatformAdminInput {
  readonly userId: string;
}

export interface RevokePlatformAdminOutput {
  readonly userId: string;
  readonly platformAdmin: false;
}

export async function revokePlatformAdmin(
  deps: RevokePlatformAdminDeps,
  input: RevokePlatformAdminInput,
): Promise<RevokePlatformAdminOutput> {
  const target = await deps.credentials.findByUserId(input.userId);
  if (target === null) throw new PlatformMembersError("MEMBER_NOT_FOUND");
  await deps.platformAdmins.revoke(input.userId);
  return { userId: input.userId, platformAdmin: false };
}
