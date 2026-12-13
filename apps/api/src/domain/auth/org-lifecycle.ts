/**
 * Pure domain rules for organization disablement / read-only degradation (F22 / O-29 #3, O-12).
 *
 * No clock, no I/O: callers supply timestamps (same rationale as `lockout.ts`) so retention
 * calculations relative to `disabledAt` stay directly testable.
 */
import { auth as C } from "@repo/contracts";
import type { PermissionDecision } from "../identity/permission-decision";

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Retention deadline = `disabledAt` + retention period.
 *
 * ⚠ Sole place converting `AUTH_POLICY.orgRetentionDays` (180, from O-01) into a Date.
 *   Migrations intentionally omit `DEFAULT now() + interval '180 days'` to avoid a second
 *   copy that could silently drift from TypeScript.
 */
export function retentionUntil(disabledAt: Date): Date {
  return new Date(disabledAt.getTime() + C.AUTH_POLICY.orgRetentionDays * DAY_MS);
}

/**
 * "Only admins may export" (O-29 #3), distilled into a single pure predicate.
 *
 * ## ⚠ Intentional boundary note (`KNOWN_CONTRACT_GAPS.C11`)
 *
 * Although `domain.md` section 0 states `auth` does not make permission decisions, V6
 * ("disabled org degrades to read-only, admin-only export") had acceptance criteria without
 * a corresponding identity operation (`coverage.md` gap A-2). Centralizing the check here
 * prevents `if (role !== 'admin')` from leaking across controllers and repositories.
 *
 * ⚠ `compliance` is excluded: dual of D-18 ("admin is not superuser") — compliance officers
 *   audit chains/retention/trash queues without gaining bulk content read access (UC-0.3 R7).
 */
export function canExportOrganization(orgRole: string | null): boolean {
  return orgRole === "admin";
}

/**
 * `PermissionDecision` form of `canExportOrganization`, for use with `discloseDecided`.
 *
 * ## Why export goes through `Guarded<T>` (`discloseDecided` instead of `disclose`)
 *
 * Org manifests are tenant data, so `lint-permission-paths` requires routing through
 * `application/security/permission-filter`. `disclose` uses `authorize` (org ∧ project ∧ scope),
 * which falls back to `org-wide` when no `acl_bindings` row exists and would allow every org
 * member. `discloseDecided` is meant for stricter domain-owned rules (like F03 `decideContentRead`)
 * that are directly unit-tested in domain.
 *
 * ⚠ `projectLayer` is always `null`: export is an org-layer action with no project context (I-11).
 */
export function decideOrgExport(input: {
  readonly decisionId: string;
  readonly orgRole: string | null;
  readonly teamId: string | null;
}): PermissionDecision {
  const allowed = canExportOrganization(input.orgRole);
  const orgLayer = {
    role: (input.orgRole ?? null) as PermissionDecision["orgLayer"]["role"],
    teamId: input.teamId,
    passed: allowed,
  };
  return {
    allowed,
    orgLayer,
    projectLayer: null,
    scopeLayer: { scope: "org-wide" as const, passed: allowed },
    /**
     * ⚠ Non-members and non-admin members share the same reasonCode to avoid leaking org
     *   existence / membership (same rationale as `NO_PROJECT_ROLE` in identity `usecases.md`).
     */
    reasonCode: allowed ? null : "NO_ORG_MEMBERSHIP",
    decisionId: input.decisionId,
  };
}

/**
 * Whether the organization is in read-only degraded state.
 *
 * ⚠ DB RLS (migration 0012) is the actual write enforcement; this helper only provides a
 *   consistent UI read ("Organization disabled · Read-only" banner) and must not become a
 *   second application-layer write gate.
 */
export function isReadOnly(status: string): boolean {
  return status === "disabled";
}
