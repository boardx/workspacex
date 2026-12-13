/**
 * I-P33 check: `projects` has a closed column set.
 *
 * Pure function in the innermost layer (no clock, I/O, or PostgreSQL knowledge): answers
 * whether a supplied list of column names equals the contract-permitted set. Tests read the
 * actual schema from PostgreSQL and feed it here.
 *
 * ## Why this is a pure function with whitelist equality
 *
 * Extracting the check lets tests feed synthetic bad column sets to verify it actually fails
 * (falsifiability). Whitelist equality (rather than a blacklist) catches any unexpected new
 * column someone adds casually. `PROJECTS_COLUMNS` is also cross-checked against contract
 * `project.Project` fields (camelCase -> snake_case) so stealth edits leave a clear diff.
 */
import { project } from "@repo/contracts";

/**
 * Exactly these five columns: container identity, org ownership, status, and kind.
 *
 * ⚠ Adding workshop-specific columns (agenda segments, groups, blueprint refs, etc.) violates
 *   Q-12 ruling C — those belong in the `workshops` subtype table.
 */
export const PROJECTS_COLUMNS = ["id", "org_id", "name", "status", "kind"] as const;

export type ProjectsColumn = (typeof PROJECTS_COLUMNS)[number];

export interface ProjectsColumnSetVerdict {
  /** True iff exact set equality holds (neither superset nor blacklist). */
  ok: boolean;
  /** Columns present in DB but not in the whitelist. */
  extra: string[];
  /** Columns in the whitelist but missing from DB (e.g. unapplied/reverted migration). */
  missing: string[];
}

/**
 * ⚠ Accepts `readonly string[]` (not `ProjectsColumn[]`) so negative tests can pass invalid
 *   column names without a compile-time error.
 */
export function checkProjectsColumnSet(actual: readonly string[]): ProjectsColumnSetVerdict {
  const allowed = new Set<string>(PROJECTS_COLUMNS);
  const seen = new Set<string>(actual);
  const extra = [...seen].filter((c) => !allowed.has(c)).sort();
  const missing = [...allowed].filter((c) => !seen.has(c)).sort();
  return { ok: extra.length === 0 && missing.length === 0, extra, missing };
}

/**
 * Converts a contract field name (camelCase) to a DB column name (snake_case) so contract
 * `project.Project` fields can be mechanically compared against `PROJECTS_COLUMNS`.
 */
export function contractFieldToColumn(field: string): string {
  return field.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
}

/** Column set declared by contract `project.Project` — cross-check reference, not a second whitelist. */
export function contractProjectColumns(): string[] {
  return Object.keys(project.Project.shape).map(contractFieldToColumn).sort();
}
