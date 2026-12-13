/**
 * F122 -- single source of truth for `readOnlyReason` in `listProjects`.
 *
 * Contract `ProjectListItem.readOnlyReason` is `"archived" | "org-disabled" | null`: the two
 * read-only states must remain distinguishable (Q-5 B <-> Q-7 #3, UC-P2). Never duplicate
 * this derivation in controllers or SQL.
 *
 * ## Precedence when both conditions hold
 *
 * `archived` takes priority because it is the project's own state (closer causal explanation)
 * while `org-disabled` is an org-level condition. Both render read-only; the badge picks the
 * more direct reason (reported in issue #103).
 */
export interface ReadOnlyReasonInput {
  readonly projectStatus: "active" | "archived";
  readonly orgStatus: "active" | "disabled";
}

export type ReadOnlyReason = "archived" | "org-disabled" | null;

export function deriveReadOnlyReason(input: ReadOnlyReasonInput): ReadOnlyReason {
  if (input.projectStatus === "archived") return "archived";
  if (input.orgStatus === "disabled") return "org-disabled";
  return null;
}
