/**
 * Container kind -> 1:1 subtype table mapping (F116 / U-9 ruling A).
 *
 * ## Why this mapping lives in `domain/` rather than a repository
 *
 * Same reason as `projects-column-set.ts`: it encodes the adjudicated schema shape. Typing it
 * with `satisfies Record<ProjectKind, string>` turns any newly added `ProjectKind` without a
 * subtype table into a compile-time error.
 *
 * ⚠ Table names are never concatenated dynamically (`${kind}s`): `workshop -> workshops`
 *   happens to match, while `general -> general_projects` does not.
 *
 * #4615 (2026-09-29 human ruling superseding Q-12): `research_project` / `user_insight` were
 * merged into `general`, `research_projects` renamed to `general_projects`, and `user_insights`
 * dropped (migration `20260929050000_pw_w1_general_project_kind.sql`).
 */
import type { ProjectKind } from "./create-project-rules";

export const SUBTYPE_TABLE = {
  workshop: "workshops",
  general: "general_projects",
} as const satisfies Record<ProjectKind, string>;

export type SubtypeTable = (typeof SUBTYPE_TABLE)[ProjectKind];

/** Set of all subtype table names, used to assert no unexpected subtype table was written. */
export const SUBTYPE_TABLES = Object.values(SUBTYPE_TABLE) as readonly SubtypeTable[];
