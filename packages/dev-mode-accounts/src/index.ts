/**
 * Development mode preset accounts — single source of truth.
 *
 * ## Problem Solved
 *
 * E2E agents frequently stumble on account management: ad-hoc account creation causes
 * collisions (concurrent workers logging into the same account kick each other out via
 * `kick-device-invalidates-session`; see account-splitting comments in
 * `apps/web/e2e/fullstack-smoke-fixture.ts`), passwords must be tracked manually, and
 * role boundaries are re-guessed per spec. This package provides one fixed table of
 * preset accounts covering both assignable org roles (admin, member).
 * The role set comes from `identity.AssignableOrgRole`; project roles and legacy org
 * roles do not create new accounts here. E2E specs needing isolated concurrent identities
 * continue to use per-feature seeded fixtures.
 *
 * ## Not a Second Login Path
 *
 * These accounts still go through the real `POST /auth/login` (`apps/web/lib/auth.ts`
 * `login()`) authentication pipeline (bcrypt check, lockout, session issuance) — not a
 * backdoor bypassing auth. "Skipping login" means agents do not have to fill `/login`
 * forms or create accounts on the fly, not bypassing authorization.
 *
 * ## Production Hard Gate
 *
 * Seed scripts (`apps/api/scripts/seed-dev-mode-accounts.ts`) and any runtime code
 * reading this data must call `assertDevModeAllowed()` first, which throws immediately
 * when `NODE_ENV === "production"`, matching the `KERNEL_ALLOW_TEST_PRINCIPAL` hard-gate
 * pattern (see `session-token-principal-resolver.ts`).
 */
import { identity } from "@repo/contracts";
import { z } from "zod";

export const DEV_MODE_ORG_NAME = "Dev Mode Org";

/** Explicit switch enabling dev-mode seed/login helpers; does nothing when unset (no implicit default). */
export const DEV_MODE_ENABLED_ENV = "WORKSPACEX_DEV_MODE";

export const DevModeAccountSchema = z.object({
  role: identity.AssignableOrgRole,
  email: z.string().email(),
  password: z.string().min(12),
  displayName: z.string().min(1),
});
export type DevModeAccount = z.infer<typeof DevModeAccountSchema>;
export type DevModeOrgRole = z.infer<typeof identity.AssignableOrgRole>;

/**
 * Fixed preset accounts, one per assignable org role, committed to the repository.
 * Only seeded or usable outside production when `WORKSPACEX_DEV_MODE=1` is explicitly
 * set, so committing these fixture credentials is not a secret leak (same convention
 * as hardcoded test passwords in `fullstack-smoke-fixture.ts`).
 */
export const DEV_MODE_ACCOUNTS: readonly DevModeAccount[] = Object.freeze([
  {
    role: "admin",
    email: "dev-mode-admin@workspacex.test",
    password: "DevMode-Admin-Preset-2026!",
    displayName: "Dev Mode Admin",
  },
  {
    role: "consultant",
    email: "dev-mode-consultant@workspacex.test",
    password: "DevMode-Consultant-Preset-2026!",
    displayName: "Dev Mode Member",
  },
]);

export function getDevModeAccount(role: DevModeOrgRole): DevModeAccount {
  const found = DEV_MODE_ACCOUNTS.find((a) => a.role === role);
  if (!found) {
    throw new Error(
      `no dev-mode preset account for role "${role}" — valid roles: ${DEV_MODE_ACCOUNTS.map((a) => a.role).join(", ")}`,
    );
  }
  return found;
}

/**
 * Unified hard gate for dev-only behavior. Throws immediately in production —
 * matching `KERNEL_ALLOW_TEST_PRINCIPAL`, all readers of preset account data must pass this gate.
 */
export function assertDevModeAllowed(): void {
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "dev-mode preset accounts are unreachable in production (NODE_ENV=production) — this is not a bypass, it is test-only fixture data",
    );
  }
}

/** Dev mode is enabled only when `WORKSPACEX_DEV_MODE=1` and `NODE_ENV !== "production"`. */
export function isDevModeEnabled(): boolean {
  return process.env[DEV_MODE_ENABLED_ENV] === "1" && process.env.NODE_ENV !== "production";
}
