/**
 * "Platform Admin" -- platform-admin-role delta (2026-09-03 human feedback): platform
 * superuser is granted purely via env vars, making SSH config edits too heavy for daily
 * operations (viewing feedback and system errors). This adds a second identity that is
 * narrower in permissions, persisted in the database, and grantable via UI — without
 * turning platform superuser itself into a clickable toggle. The "never persisted" design
 * in `domain/system/platform-superuser.ts` remains unchanged and its rationale still holds.
 *
 * `PlatformAdminRepository` (table `platform_admins`) answers who is a platform admin;
 * this file only defines the combined admission rule "platform operator = platform
 * superuser OR platform admin" in the same pure-function style as `isPlatformSuperuserEmail`,
 * with no I/O for straightforward unit testing.
 *
 * ⚠ This check is ONLY for admission (viewing rosters and system errors). "Who can
 *   grant/revoke platform admin" is a separate, stricter question whose answer is always
 *   "platform superuser only" — see `grantPlatformAdmin`/`revokePlatformAdmin` in
 *   `PlatformMemberController`. Those routes do not call this function and only accept
 *   `PlatformSuperuserGuard`; this function must never be used to relax that boundary.
 */
export function isPlatformOperator(isSuperuser: boolean, isPlatformAdmin: boolean): boolean {
  return isSuperuser || isPlatformAdmin;
}
