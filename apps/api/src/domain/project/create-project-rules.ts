/**
 * F117 -- three pure domain rules for `createProject`, kept in the innermost layer so each
 * adjudicated boundary is directly testable without repositories, transactions, or DI:
 *
 *   1. Who can create      Org role (updated over time; see `canCreateProject` / `canManageProjectLifecycle`)
 *   2. Closed `kind` set   Matches contract `ProjectKind` and the DB CHECK constraint
 *   3. Idempotency key     uc-00-1 E5: "same creation request" = identical tuple fingerprint
 *
 * ⚠ 2026-08-16 human ruling (superseding Q-4 #2): the creator automatically receives the
 *   highest project role (`facilitator` + `is_host`). That write lives in
 *   `PgProjectRepository.create()` (an extra `project_memberships` row in the same transaction)
 *   and is verified by `tests/project/create-project-org-role-gate.test.ts`.
 */
import { createHash } from "node:crypto";
import { project } from "@repo/contracts";
import type { z } from "zod";
import type { OrgRole } from "../identity/roles";

/** Closed set of contract project kinds — referenced directly, never copied. */
export const PROJECT_KINDS = project.ProjectKind.options;

/**
 * ⚠ Derived via `z.infer<typeof project.ProjectKind>`, NOT `(typeof PROJECT_KINDS)[number]`.
 *   `lint-contract-source` enforces deriving from the contract schema so local array edits
 *   cannot silently redefine the contract type (same pattern as `domain/identity/roles.ts`).
 */
export type ProjectKind = z.infer<typeof project.ProjectKind>;
export type ProjectCreationProfile = z.infer<typeof project.ProjectCreationProfile>;

/** An ordinary member may create a project in their own organization. */
export function canCreateProject(orgRole: OrgRole | null): boolean {
  return orgRole === "consultant" || canManageProjectLifecycle(orgRole);
}

/** Organization-level permission for archiving, restoring, and tagging projects. */
export function canManageProjectLifecycle(orgRole: OrgRole | null): boolean {
  return orgRole === "lead" || orgRole === "admin";
}

/**
 * Checks whether `v` is in the closed set of project kinds.
 *
 * ⚠ Second of three defense layers:
 *   1. Contract `.strict()` + `ZodBodyPipe` — rejects malformed HTTP bodies (400)
 *   2. This function                        — rejects non-HTTP callers (`INVALID_KIND`)
 *   3. DB `projects_kind_check`             — rejects writes bypassing application
 */
export function isProjectKind(v: unknown): v is ProjectKind {
  return typeof v === "string" && (PROJECT_KINDS as readonly string[]).includes(v);
}

/** Identifying fields of a creation request (contract `createProject.in` + actor). */
export interface CreationRequestIdentity {
  readonly orgId: string;
  readonly actorId: string;
  readonly kind: string;
  readonly name: string;
  readonly blueprintVersionId: string | null;
  readonly courseTag?: string;
  readonly aidtCover?: string;
  readonly profile?: ProjectCreationProfile;
}

/**
 * Separator: NUL byte, non-printable and rejected by PostgreSQL `text`, so it can never
 * appear in user-supplied fields and cause silent hash collisions (unlike `:`).
 */
const SEP = "\u0000";

/**
 * Idempotency fingerprint for "same creation request" (uc-00-1 E5).
 *
 * ⚠ The contract intentionally omits an idempotency key (`KNOWN_CONTRACT_GAPS.P9`); this
 *   implementation trade-off is documented in `migrations/0026-f117-create-project-idempotency.sql`.
 * ⚠ `null` vs `""` for `blueprintVersionId` are encoded distinctly so they never collide.
 */
export function creationFingerprint(req: CreationRequestIdentity): string {
  const blueprint = req.blueprintVersionId === null ? "null" : `id${req.blueprintVersionId}`;
  const parts = [req.orgId, req.actorId, req.kind, req.name, blueprint];
  // Preserve the exact legacy byte sequence when profile is absent.
  if (req.profile !== undefined) parts.push(req.profile);
  if (req.courseTag !== undefined) parts.push(req.courseTag);
  if (req.aidtCover !== undefined) parts.push("aidtCover", req.aidtCover);
  return createHash("sha256").update(parts.join(SEP), "utf8").digest("hex");
}
