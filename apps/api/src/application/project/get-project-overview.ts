/**
 * UC-P3 `getProjectOverview` -- overview **allowlist of four items** (Q-6② decision), with three
 * distinguishable states (empty / dependency failure / layered unauthorized, `usecases.md` UC-P3 + uc-00-2 V9).
 *
 * ## The allowlist is closed, and this is its sole assembly point
 *
 * Current agenda segment · counts of four project roles · backflow list · blueprint name and version -- **only these four**.
 * Adding a fifth item amends a signed-off contract and is not a decision this function may make (verbatim from contract header).
 *
 * ## How the three states are distinguished
 *
 *   Empty                -- returns normally with empty/zero values (`backflow: []`, four 0s in `roleCounts`,
 *                           `currentAgendaSegment: null`), **never throws**.
 *   Dependency failure   -- `DEPENDENCY_UNAVAILABLE`; any repository/binding read failure maps to it,
 *                           distinct from empty at the type level (return vs throw), so the frontend renders
 *                           "explainable error + retry" rather than an empty list.
 *   Layered unauthorized -- `authorize()` already separates "blocked at org layer" (`ADMIN_NOT_SUPERUSER`) from
 *                           "blocked at project layer" (`NO_PROJECT_ROLE`) into two distinct reasonCodes
 *                           (`decide()` in `domain/identity/permission-decision.ts`); this function simply
 *                           forwards that existing distinction instead of collapsing it into a single 403.
 *
 * ## Why the backflow list **reuses** `listBackflow` instead of re-querying
 *
 * I-P24 already locked and passed the backflow list's route/fields/badges/empty state/failure codes (phase-00 F06).
 * This feature only provides its project-side projection: call `listBackflow` without rewriting the
 * `bindings.listForProject` query or duplicating authorization -- `listBackflow` itself re-checks the
 * same `read.published` action, which should agree with the check at the start of this function (see comment below).
 *
 * ## Why this function **also calls `authorize()` itself** rather than relying solely on `listBackflow`
 *
 * `listBackflow`'s failure surface only has `NO_PROJECT_ROLE` (`NoProjectRoleError` in `binding-errors.ts`
 * **collapses** `ADMIN_NOT_SUPERUSER` and ordinary no-role into the same error class).
 * `getProjectOverview.err`, however, lists them as two distinct codes -- the layered distinction required
 * by the contract is only available by reading `decision.reasonCode` directly, as `listBackflow`'s error type drops it.
 *
 * ## Why the blueprint field is always `null`
 *
 * `createProject` has **no column capable of storing `blueprintVersionId`**
 * (see footer comment of `infrastructure/project/pg-project-repository.ts` and
 * contract `KNOWN_CONTRACT_GAPS.P4`/`P9`) -- the blueprint table itself waits for F23.
 * This function does not invent a column to patch the gap: that would cross both F23 and I-P33 (`projects` closed column set).
 */
import { NoProjectRoleError } from "../artifact/binding-errors";
import type { BackflowEntryRecord, BindingDeps } from "../artifact/binding-ports";
import { listBackflow } from "../artifact/list-backflow";
import { authorize, type AuthorizeDeps } from "../identity/authorize";
import type { OrgId } from "../../domain/org-id";
import type { ProjectKind } from "../../domain/project/create-project-rules";
import { ProjectError } from "./errors";
import type {
  OverviewAgendaSegment,
  OverviewRoleCounts,
  ProjectOverviewRepository,
} from "./ports";

/**
 * The **exact same action literal** as `BACKFLOW_READ_ACTION` in `list-backflow.ts`, by design:
 * overview and backflow list ask the same question -- "can you view published items of this project".
 * Each side defines its own constant rather than sharing a symbol, for the same reason `project.ts`
 * handles `STEP_GATE_CODES`: we want proof that the identical name is intentional, not a cross-bundle dependency.
 */
export const OVERVIEW_READ_ACTION = "read.published";

export interface GetProjectOverviewInput {
  readonly userId: string;
  readonly orgId: OrgId;
  readonly projectId: string;
}

export interface GetProjectOverviewDeps {
  readonly repo: ProjectOverviewRepository;
  readonly auth: AuthorizeDeps;
  /** Reuses `listBackflow`; see file header. */
  readonly binding: BindingDeps;
}

export interface GetProjectOverviewOutput {
  readonly projectId: string;
  readonly name: string;
  readonly kind: ProjectKind;
  readonly status: "active" | "archived";
  readonly currentAgendaSegment: OverviewAgendaSegment | null;
  readonly roleCounts: OverviewRoleCounts | null;
  readonly backflow: readonly BackflowEntryRecord[];
  readonly blueprint: { readonly name: string; readonly version: number } | null;
}

export async function getProjectOverview(
  deps: GetProjectOverviewDeps,
  input: GetProjectOverviewInput,
): Promise<GetProjectOverviewOutput> {
  const decision = await authorize(deps.auth, {
    userId: input.userId,
    orgId: input.orgId,
    projectId: input.projectId,
    object: { kind: "project", id: input.projectId },
    action: OVERVIEW_READ_ACTION,
  });
  if (!decision.allowed) {
    // Layering: `decide()` already separates "org-layer actor crossing into project layer" (ADMIN_NOT_SUPERUSER) from
    // "no project role at all" (NO_PROJECT_ROLE) into two distinct reasonCodes -- here we simply
    // forward them rather than inventing the distinction. Any other reasonCode (theoretically unreachable: this operation has no
    // team-visibility scope binding, so `scopePassed` is always true) folds into NO_PROJECT_ROLE rather than
    // letting an undeclared contract code escape as a 500.
    throw new ProjectError(
      decision.reasonCode === "ADMIN_NOT_SUPERUSER" ? "ADMIN_NOT_SUPERUSER" : "NO_PROJECT_ROLE",
    );
  }

  let snapshot;
  try {
    snapshot = await deps.repo.getProjectSnapshot(input.orgId, input.projectId);
  } catch {
    throw new ProjectError("DEPENDENCY_UNAVAILABLE");
  }
  if (snapshot === null) {
    // Authorization checks membership, not "whether this project exists" -- a nonexistent container and an existing
    // container where the caller has no role must be indistinguishable externally (verbatim from `permission-decision.ts` header:
    // "`NO_PROJECT_ROLE` and 'project does not exist' must be indistinguishable"). Reuse the same code here.
    throw new ProjectError("NO_PROJECT_ROLE");
  }

  let currentAgendaSegment: OverviewAgendaSegment | null = null;
  let roleCounts: OverviewRoleCounts | null = null;
  if (snapshot.kind === "workshop") {
    try {
      [currentAgendaSegment, roleCounts] = await Promise.all([
        deps.repo.getCurrentAgendaSegment(input.orgId, input.projectId),
        deps.repo.getWorkshopRoleCounts(input.orgId, input.projectId),
      ]);
    } catch {
      throw new ProjectError("DEPENDENCY_UNAVAILABLE");
    }
  }
  // Non-workshop kinds: both fields are always null -- "the four project roles do not apply" is the 2026-07-30 human narrowing
  // decision, not missing data in this function (verbatim in contract `getProjectOverview.out`).

  let backflow: BackflowEntryRecord[];
  try {
    backflow = await listBackflow(deps.binding, {
      userId: input.userId,
      orgId: input.orgId,
      projectId: input.projectId,
    });
  } catch (e) {
    if (e instanceof NoProjectRoleError) {
      // Authorization already ran at the top of this function for the same action/target -- this branch is practically unreachable;
      // if reached, report it as a real permission gap rather than silently swallowing it as a dependency failure.
      throw new ProjectError("NO_PROJECT_ROLE");
    }
    throw new ProjectError("DEPENDENCY_UNAVAILABLE");
  }

  return {
    projectId: input.projectId,
    name: snapshot.name,
    kind: snapshot.kind,
    status: snapshot.status,
    currentAgendaSegment,
    roleCounts,
    backflow,
    // KNOWN_CONTRACT_GAPS.P4 / P9: `createProject` has no column to store
    // `blueprintVersionId`, and this function does not invent one -- see file header.
    blueprint: null,
  };
}
