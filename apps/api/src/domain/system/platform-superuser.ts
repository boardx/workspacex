/**
 * "Platform Superuser" -- an identity completely independent of organization roles
 * (`OrgRole`), existing for one purpose: reading `error_logs` (see `list()` header in
 * `application/ports/error-log.port.ts` and `system-error-logs.ts` in `@repo/contracts`).
 *
 * ## Why this is neither another `OrgRole` value nor persisted in the database
 *
 * `error_logs` has no `org_id` — tying read access to any organization role would turn
 * "being an admin in some org" (unrelated to this table) into a key for viewing
 * platform-wide errors. Persisting it (e.g. an `is_platform_superuser` column) would
 * also make it inherit org-level account management surfaces (invite, transfer, delete),
 * whereas its only needed operation is reading a diagnostic table. A deploy-time
 * env-var whitelist modifiable only by ops is all it needs.
 *
 * ⚠ Pure function, does not read `process.env` — env reading stays with the caller
 *   (`interface`-layer controller). This only checks whether an email is in the given
 *   whitelist so it can be unit-tested in isolation.
 */
export function isPlatformSuperuserEmail(email: string, whitelist: readonly string[]): boolean {
  const normalized = email.trim().toLowerCase();
  if (normalized === "") return false;
  return whitelist.some((w) => w.trim().toLowerCase() === normalized);
}

/**
 * Parses the `PLATFORM_SUPERUSER_EMAILS` env var (comma-separated) into a whitelist array.
 *
 * ⚠ Defaults to an empty array, NOT "allow everyone" — in a deployment where this env var
 *   is unset, system error read endpoints must return 403 to everyone rather than fail open.
 */
export function platformSuperuserWhitelistFromEnv(raw: string | undefined): readonly string[] {
  if (raw === undefined || raw.trim() === "") return [];
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}
