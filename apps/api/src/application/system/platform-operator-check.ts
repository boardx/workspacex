/**
 * **Boolean version** of "is this principal a platform operator" -- `PlatformOperatorGuard` checks
 * the same thing, but its shape is "403 if not", which does not fit scenarios like the inbox where
 * non-operators simply omit that half silently (see `packages/contracts/src/inbox.ts` header:
 * "system error source for non-superusers: do not error, just omit"). This **reuses line-for-line**
 * the guard's logic (same `isPlatformOperator` domain function + same two repositories) without
 * inventing a second check -- merely turning "throw" into "return false".
 */
import type { CredentialRepository } from "../auth/ports";
import type { PlatformAdminRepository } from "./platform-admin-ports";
import { isPlatformOperator } from "../../domain/system/platform-admin";
import { isPlatformSuperuserEmail, platformSuperuserWhitelistFromEnv } from "../../domain/system/platform-superuser";

export async function isRequestorPlatformOperator(
  deps: { readonly credentials: CredentialRepository; readonly platformAdmins: PlatformAdminRepository },
  userId: string,
): Promise<boolean> {
  const credential = await deps.credentials.findByUserId(userId);
  const whitelist = platformSuperuserWhitelistFromEnv(process.env.PLATFORM_SUPERUSER_EMAILS);
  const isSuperuser = isPlatformSuperuserEmail(credential?.email ?? "", whitelist);
  const isAdmin = isSuperuser ? false : await deps.platformAdmins.isPlatformAdmin(userId);
  return isPlatformOperator(isSuperuser, isAdmin);
}
