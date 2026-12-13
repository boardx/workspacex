/**
 * `grantPlatformAdmin` (platform-admin-role delta) -- grant platform admin role to an existing account.
 *
 * Authorization is already enforced in two layers at the interface layer (class-level
 * `PlatformOperatorGuard` + method-level `PlatformSuperuserGuard`; see `platform-member.controller.ts`) --
 * only true platform superusers (env-var allowlist) can reach here. This file does not re-check
 * authorization; it only verifies "does target account exist" and persists. Idempotent: granting
 * an account that is already a platform admin still succeeds with a single row.
 */
import type { CredentialRepository } from "../auth/ports";
import type { PlatformAdminRepository } from "./platform-admin-ports";
import { PlatformMembersError } from "./platform-members-errors";

export interface GrantPlatformAdminDeps {
  readonly credentials: CredentialRepository;
  readonly platformAdmins: PlatformAdminRepository;
}

export interface GrantPlatformAdminInput {
  readonly actorId: string;
  readonly userId: string;
}

export interface GrantPlatformAdminOutput {
  readonly userId: string;
  readonly platformAdmin: true;
}

export async function grantPlatformAdmin(
  deps: GrantPlatformAdminDeps,
  input: GrantPlatformAdminInput,
): Promise<GrantPlatformAdminOutput> {
  const target = await deps.credentials.findByUserId(input.userId);
  if (target === null) throw new PlatformMembersError("MEMBER_NOT_FOUND");
  await deps.platformAdmins.grant(input.userId, input.actorId);
  return { userId: input.userId, platformAdmin: true };
}
