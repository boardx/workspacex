/**
 * @repo/contracts — contract bundle `segment-engine` (phase-10-live-collaboration-orchestration, F03/F04).
 *
 * WARNING: **Draft contract, backend not yet implemented**: landed ahead of F03/F04 implementation
 * to satisfy the ADR-023 third-artifact existence gate (`lint-third-artifact.mjs`) and downstream
 * sprint references; no controller currently consumes it and `apps/api` has no route yet.
 * Derived verbatim from `phases/phase-10-live-collaboration-orchestration/contracts/segment-engine/usecases.md`
 * (signed off in `design-signoff.md`, status: confirmed, 2026-08-20 usamshen) — no unapproved
 * fields are added.
 *
 * ## Single source of truth for segment state (`domain.md` invariant 1)
 * `listAgendaSegments`/`advanceAgendaSegment` (wired in F963, defined in `project.ts`) are the
 * single source of truth. This bundle re-exports them rather than re-declaring isomorphic types or
 * operations, adding only `getSegmentCountdown` (skeleton draft across the phase-01 agenda bundle).
 */
import { z } from "zod";
import { operations as projectOperations, AgendaSegment } from "./project";

/* ── Reused, not newly defined (domain.md invariant 1) ─────────────── */

/** Orchestration status bar must render these two operations directly rather than issuing a second query for duplicate state. */
export const listAgendaSegments = projectOperations.listAgendaSegments;
export const advanceAgendaSegment = projectOperations.advanceAgendaSegment;
export { AgendaSegment };

/* ─────────────────────────── Operations ────────────────────────── */

export const operations = {
  listAgendaSegments,
  advanceAgendaSegment,

  /**
   * UC `getSegmentCountdown` (F04, read, **new, spans the phase-01 agenda bundle**).
   *
   * WARNING: **Ownership undecided** (`design-signoff.md` hard blocker): `listAgendaSegments`
   * currently returns `{title, state}` without remaining duration. This operation is a **contract
   * change request** toward the phase-01 agenda bundle, not an approved phase-01 field — whether
   * it belongs on `AgendaSegment` or as a standalone read-only port in this bundle must be decided
   * through phase-01's own sign-off process.
   * WARNING: Until then this field **does not exist**: the frontend status bar renders a pending
   * contract placeholder without issuing a real request (`domain.md` invariant 3). This operation
   * is registered here only as a **shape draft**; `out` may change based on phase-01's decision.
   */
  getSegmentCountdown: {
    method: "GET",
    path: "/workshops/:workshopId/agenda-segments/:segmentId/countdown",
    in: z.object({ workshopId: z.string(), segmentId: z.string() }).strict(),
    out: z
      .object({
        remainingSeconds: z.number().int().nonnegative(),
        resetAt: z.string(),
      })
      .strict(),
    err: ["NO_PROJECT_ROLE", "SEGMENT_NOT_FOUND"] as const,
  },
} as const;

/**
 * WARNING: Intentionally omitted operation/field: the basis for the "Group X needs intervention"
 * pill. Per `domain.md` invariant 4, it must not be rendered while no authoritative signal exists,
 * and no heuristic alerts may be fabricated — so no field is defined here. This shares the same
 * gap reference as `KNOWN_CONTRACT_GAPS.V1` in the `viewer-role` bundle.
 */
export const NO_NEEDS_INTERVENTION_ENDPOINT = true as const;

/**
 * Known contract gaps (following the `KNOWN_CONTRACT_GAPS` convention in `materials.ts`/`project.ts`
 * so gaps are explicitly registered rather than silently omitted).
 */
export const KNOWN_CONTRACT_GAPS = {
  /**
   * Final ownership of `getSegmentCountdown` (phase-01 agenda contract vs. standalone port in this
   * bundle) — pending architectural decision; see `design-signoff.md`.
   */
  S1_COUNTDOWN_OWNERSHIP: "见 design-signoff.md『🛑 硬阻断』与『签核前请重点确认』第二条",
  /**
   * Countdown reset mechanism (immediate reset on segment advance via WebSocket push vs. next
   * frontend poll) is undecided.
   */
  S2_COUNTDOWN_RESET_MECHANISM: "见 domain.md『[待定] 未决项』第二条",
  /** No repo-wide basis exists for the "Group X needs intervention" pill; see `domain.md` invariant 4. */
  S3_NEEDS_INTERVENTION_BASIS: "见 domain.md 不变量 4；与 viewer-role 束 KNOWN_CONTRACT_GAPS.V1 同一判据",
} as const;
