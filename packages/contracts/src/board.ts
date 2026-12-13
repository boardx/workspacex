/**
 * Contract bundle `board` — unified five-state enum for task objects (F01, phase-02-visible-outcomes).
 *
 * Authoritative spec: phases/phase-02-visible-outcomes/requirements/11-board/uc-11-1-*.md
 * R10 (O-27 valid transition matrix).
 *
 * ## Why these five values are declared only once here
 *
 * AGENTS.md warns against declaring the same fact in two places (which previously drifted five
 * times: design tokens, font scale tiers, omission reasons, withdrawal SLA, and story points).
 * Task card `status` is the next candidate: the domain layer
 * (`apps/api/src/domain/board/task-status.ts`) derives its type via `z.infer` from here without
 * re-declaring the string array; frontend consumers also import from here.
 *
 * Five states: `inbox` (not yet scheduled onto the board) -> `todo` -> `in_progress` -> `review`
 * -> `done`. There is no sixth value and no view-only state (such as a display state invented by a
 * board column) — every column must map to one of these five values in the view layer.
 */
import { z } from "zod";

export const TaskStatus = z.enum(["inbox", "todo", "in_progress", "review", "done"]);

/** Natural order of the five states (O-27 forward/backward criterion): `inbox` first, `done` last. */
export const TASK_STATUSES = TaskStatus.options;

/**
 * Source badge (F02/F03, uc-11-1 R7: six automatic intake sources + R3.5: manually created cards
 * bypass inbox and carry the manual source badge).
 *
 * Seven domain values (plus `workflow_run` for read-only projection): the six automatic intake
 * sources from uc-11-1 R7 (corresponding to F03's six source adapters) plus the manual creation
 * source from R3.5. F02 only produces the manual creation value because F03's six adapters do not
 * exist yet, but the schema carries all values upfront so F03 does not need to alter the column
 * CHECK constraint or this enum (see F02 notes).
 */
export const SourceKind = z.enum([
  "手工创建",
  "现场",
  "会前任务",
  "决策树",
  "报告缺料",
  "转写",
  "研究",
  // CT10 (phase-20 work-content R8 / I-C11): read-only projection card for workflow runs. It is
  // not persisted in the `tasks` table (`tasks_source_kind_check` intentionally excludes it since
  // run cards are a derived view, not a second source of truth) and appears only in the Board
  // projection read model. `work-content.WORKFLOW_RUN_SOURCE_KIND` derives from this value.
  "workflow_run",
]);
export const SOURCE_KINDS = SourceKind.options;
/** The only source kind actually produced within F02 scope (F03's six automatic adapters do not exist yet). */
export const MANUAL_SOURCE_KIND = "手工创建" as const;
/** CT10: source kind for workflow run cards (read-only projection, never written to `tasks`). */
export const WORKFLOW_RUN_SOURCE_KIND = "workflow_run" as const satisfies z.infer<typeof SourceKind>;

/**
 * Risk level (produced by the O-26 table in uc-11-2 R7; F03 not yet implemented). F02/F06 treats
 * this purely as an optional display/filter field — without the O-26 rule table, the stored value
 * comes directly from the manual card-creation request with no automatic derivation or override
 * validation (that belongs to F03/F09).
 */
export const RiskLevel = z.enum(["R1", "R2", "R3"]);
export const RISK_LEVELS = RiskLevel.options;

/**
 * Keys for the four semantic sections of "My Today" (uc-11-5 R12 V1; fixed literals per D-29 hard
 * constraint — implementations must not add, remove, or rename sections).
 */
export const MyTodaySectionKey = z.enum([
  "awaiting_my_judgment",
  "my_push_today",
  "ai_running_for_me",
  "waiting_on_others",
]);
export const MY_TODAY_SECTION_KEYS = MyTodaySectionKey.options;

/** Board view scope — `tasks.scope` was created in F01; this provides a derivable type alias. */
export const BoardViewScope = z.enum(["project", "global"]);
