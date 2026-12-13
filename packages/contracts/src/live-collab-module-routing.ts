/**
 * @repo/contracts — contract bundle `module-routing` (phase-10-live-collaboration-orchestration, F07/F08).
 *
 * WARNING: **Draft contract, backend not yet implemented**: landed ahead of F07/F08 implementation
 * to satisfy the ADR-023 third-artifact existence gate (`lint-third-artifact.mjs`) and downstream
 * sprint references; no controller currently consumes it and `apps/api` has no route yet.
 * Derived verbatim from `phases/phase-10-live-collaboration-orchestration/contracts/module-routing/usecases.md`
 * (signed off in `design-signoff.md`, status: confirmed, 2026-08-20 usamshen) — no unapproved
 * fields are added.
 *
 * ## F08 hard blocker (prominently flagged in `design-signoff.md`, not softened here)
 * The three field groups (`checklist` / need-to-know / generated outputs) have **no contract
 * source anywhere in the repository**. Therefore this file defines **no** operations for them;
 * F08 remains at the UI skeleton + mock stage until an independent contract design resolves their
 * ownership (see `KNOWN_CONTRACT_GAPS.R1`).
 */
import { z } from "zod";
import { VIEWER_SCOPE_DENIED } from "./live-collab-viewer-role";
import { NotReady } from "./live-collab-stage-aggregation";

/* ──────────────────────────── Entities ─────────────────────────── */

/** Unified card shape for the five modules excluding graph (Q3 ruled candidate A: current default field set). */
export const ModuleCard = z
  .object({
    id: z.string(),
    visibilityBadge: z.string(),
    statusBadge: z.string(),
    summary: z.string(),
    ownerAvatar: z.string().nullable(),
    openUrl: z.string(),
  })
  .strict();

/** The four module keys supported by `getModuleCards` — `graph` uses `getGroupGraphSummary` instead. */
export const ModuleKey = z.enum(["chat", "interview", "research", "survey"]);

/* ─────────────────────────── Operations ────────────────────────── */

export const operations = {
  /**
   * UC `getModuleCounts` (F07, read). Sidebar count badges across modules.
   *
   * WARNING: The exact downstream phase endpoints are not yet finalized (see `usecases.md`) —
   * this operation only declares the aggregated shape seen by the orchestration layer and does not
   * recount each downstream module's data independently.
   */
  getModuleCounts: {
    method: "GET",
    path: "/workshops/:workshopId/groups/:groupId/module-counts",
    in: z.object({ workshopId: z.string(), groupId: z.string() }).strict(),
    out: z
      .object({
        chat: z.number().int().nonnegative(),
        interview: z.number().int().nonnegative(),
        research: z.number().int().nonnegative(),
        survey: z.number().int().nonnegative(),
      })
      .strict(),
    /** WARNING: Reuses `VIEWER_SCOPE_DENIED` from the `viewer-role` bundle without redefinition (`domain.md` invariant 3). */
    err: [VIEWER_SCOPE_DENIED, "NO_PROJECT_ROLE"] as const,
  },

  /**
   * UC `getModuleCards` (F07, read). Unified card shape for the four non-graph modules.
   *
   * WARNING: **This bundle never re-implements internal domain logic of any module** (`domain.md`
   * invariant 2): it is read-only aggregation + routing and never writes to downstream module tables.
   */
  getModuleCards: {
    method: "GET",
    path: "/workshops/:workshopId/groups/:groupId/module-cards",
    in: z.object({ workshopId: z.string(), groupId: z.string(), moduleKey: ModuleKey }).strict(),
    out: z.object({ cards: z.array(ModuleCard) }).strict(),
    err: [VIEWER_SCOPE_DENIED, "NO_PROJECT_ROLE"] as const,
  },

  /**
   * UC `getGroupGraphSummary` (F07, read, graph-module specific).
   *
   * WARNING: **Placeholder only for this round**: the real decision mini-tree structure is owned
   * solely by the phase-02 knowledge-graph contract bundle (`usecases.md`). This operation only
   * declares the `NotReady` response shape (`{ ready, blockedBy }`), shared with
   * `stage-aggregation`'s `getKanbanBoard`/`getDecisionGraph`.
   */
  getGroupGraphSummary: {
    method: "GET",
    path: "/workshops/:workshopId/groups/:groupId/graph-summary",
    in: z.object({ workshopId: z.string(), groupId: z.string() }).strict(),
    out: NotReady,
    err: [VIEWER_SCOPE_DENIED, "NO_PROJECT_ROLE"] as const,
  },
} as const;

/**
 * Known contract gaps (following the `KNOWN_CONTRACT_GAPS` convention in `materials.ts`/`project.ts`
 * so gaps are explicitly registered rather than silently omitted).
 */
export const KNOWN_CONTRACT_GAPS = {
  /**
   * The three F08 field groups (checklist / need-to-know / generated outputs) have no contract
   * source anywhere in the repo (see hard blocker in file header). Intentionally omitted rather
   * than stubbed so it is never misread as an approved shape.
   */
  R1_F08_SIDEBAR_FIELDS_NO_SOURCE:
    "见 design-signoff.md『🛑 硬阻断』与 domain.md『[待定] 未决项』第二条；三类字段最终归属" +
    "哪个契约束（本束新建，还是分别归属对应下游 phase）尚无裁决，独立契约设计阶段前不建操作",
  /**
   * Whether the graph module should converge into the unified card shape with an expandable wrapper
   * is an open requirements question, not an implementation detail (see `domain.md` open item #1).
   */
  R2_GRAPH_CARD_SHAPE_CONVERGENCE: "见 domain.md『[待定] 未决项』第一条",
  /**
   * Cross-module navigation context propagation (URL params / frontend state / server session)
   * needs alignment with the four downstream phases; `ModuleCard.openUrl` is currently a plain
   * string and may later narrow to structured navigation params.
   */
  R3_CROSS_MODULE_CONTEXT_CARRY: "见 usecases.md『签核前请重点确认』第二条",
} as const;
