/**
 * @repo/contracts — contract bundle `viewer-role` (phase-10-live-collaboration-orchestration, F01/F02).
 *
 * WARNING: **Draft contract, backend not yet implemented**: landed ahead of F01/F02 implementation
 * to satisfy the ADR-023 third-artifact existence gate (`lint-third-artifact.mjs`) and downstream
 * sprint references; no controller currently consumes it and `apps/api` has no route yet.
 * Derived verbatim from `phases/phase-10-live-collaboration-orchestration/contracts/viewer-role/usecases.md`
 * (signed off in `design-signoff.md`, status: confirmed, 2026-08-20 usamshen) — no unapproved
 * fields are added.
 *
 * Field-name single source: `domain.md` (viewer visibility matrix). `VIEWER_SCOPE_DENIED` is the
 * shared error code introduced by this bundle; `module-routing` and `stage-aggregation` reuse this
 * single constant rather than redefining equivalent codes (`domain.md` invariant 3).
 */
import { z } from "zod";

/* ──────────────────────────── Entities ─────────────────────────── */

/**
 * A viewer option the current user can switch to.
 *
 * WARNING: `statusSuffix` (e.g., F01 "missing N" / "needs intervention" suffixes) is declared as
 * nullable here: no repo-wide basis exists for "needs intervention" (`design-signoff.md`
 * `scope_note`), so `null` renders a pending-contract placeholder on the frontend rather than a
 * fabricated string. The "missing N" metric is owned by `getGroupCheckinBoard` in `group-checkin`
 * (`domain.md` invariant 5: single source of truth for attendance) and only forwarded here.
 */
export const ViewerOption = z
  .object({
    id: z.string(),
    kind: z.enum(["stage", "group"]),
    label: z.string(),
    statusSuffix: z.string().nullable(),
  })
  .strict();

/**
 * Current signed-in user's role in this project. Matches the inline
 * `z.enum(["facilitator", "groupLead", "member", "observer"])` values used in `project.ts`
 * (which does not export a named type); not a separate role system.
 */
export const ViewerCurrentRole = z.enum(["facilitator", "groupLead", "member", "observer"]);

/* ─────────────────────────── Operations ────────────────────────── */

export const operations = {
  /**
   * UC `getViewerOptions` (F01/F02, read).
   *
   * WARNING: Server-authoritative (`domain.md` invariant 1: the frontend must never re-filter data
   * locally by role name) — `out.viewers` is the exact visible set.
   * WARNING: `userId` is read from the server session, never trusted from the client (`usecases.md`),
   * so `in` intentionally omits `userId`.
   */
  getViewerOptions: {
    method: "GET",
    path: "/workshops/:workshopId/viewer-options",
    in: z.object({ workshopId: z.string() }).strict(),
    out: z
      .object({
        viewers: z.array(ViewerOption),
        currentRole: ViewerCurrentRole,
      })
      .strict(),
    /**
     * WARNING: Mechanical assertion points for invariants 2/3/4:
     * - groupLead / member: `viewers` contains exactly one `kind: "group"` entry matching their group
     * - observer: `viewers` has length 1 with `kind === "stage"`
     * - facilitator: may include `kind: "stage"` and all `kind: "group"` entries
     */
    err: ["UNAUTHENTICATED", "PROJECT_NOT_FOUND"] as const,
  },

  /**
   * UC `getRoleScopeNote` (F02, read).
   *
   * WARNING: Top banner prompt text comes from the server rather than a hardcoded frontend map so
   * copy for all four roles is maintained in one place (`usecases.md`).
   */
  getRoleScopeNote: {
    method: "GET",
    path: "/workshops/:workshopId/viewer-role-scope-note",
    in: z.object({ workshopId: z.string() }).strict(),
    out: z
      .object({
        role: ViewerCurrentRole,
        promptText: z.string(),
      })
      .strict(),
    err: ["UNAUTHENTICATED", "PROJECT_NOT_FOUND"] as const,
  },
} as const;

/**
 * Shared error code — `VIEWER_SCOPE_DENIED` is the **single source of truth** reused by
 * `module-routing` and `stage-aggregation` permission-denial paths (`domain.md` invariant 3).
 *
 * WARNING: When an observer tries to access a group detail endpoint directly (chat / interview
 * transcript), this code belongs in that target endpoint's `err` list, not in `getViewerOptions`.
 */
export const VIEWER_SCOPE_DENIED = "VIEWER_SCOPE_DENIED" as const;

/**
 * Known contract gaps (following the `KNOWN_CONTRACT_GAPS` convention in `materials.ts`/`project.ts`
 * so gaps are explicitly registered rather than silently omitted).
 */
export const KNOWN_CONTRACT_GAPS = {
  /**
   * F01 "needs intervention" status suffix: no repo-wide basis exists (`design-signoff.md`
   * `scope_note`); `ViewerOption.statusSuffix` being nullable reflects this gap in the type system,
   * and implementations must not invent heuristics before a basis is decided.
   */
  V1_NEEDS_INTERVENTION_SUFFIX_BASIS:
    "见 design-signoff.md scope_note 与 segment-engine 束 domain.md 不变量 4（同一判据的另一处消费点，" +
    "全仓不得出现第二份『需介入』判据）；判据裁决前 statusSuffix 恒为 null",
  /**
   * Whether groupLead/observer can view the member attendance list — `group-checkin`'s `ui.md`
   * marks that cell empty; this bundle provides only the role itself, not field-level visibility
   * inside `group-checkin`.
   */
  V2_GROUP_LEAD_OBSERVER_CHECKIN_VISIBILITY:
    "见 group-checkin 束 coverage.md 反向检查段落；本束 getViewerOptions 只回答『能看哪个视角』，" +
    "不回答『某视角内某个字段是否可见』——后者归 group-checkin 束自己的契约",
} as const;
