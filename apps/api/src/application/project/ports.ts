/**
 * Repository port for F117. Defined by `application`, implemented by `infrastructure` (dependency inversion).
 *
 * ## Why there is only one method, and why it wraps both row writes
 *
 * If the port were split into `insertProject()` + `insertSubtypeRow()`, atomicity would depend on
 * **caller discipline** -- and callers are code that the next person can reorder. The intermediate
 * state I-P34 aims to rule out ("container exists without subtype row") would be **expressible**
 * under that port shape, so it would eventually happen.
 *
 * One method = the transaction boundary belongs to the implementation; callers do not even have
 * the syntax to split it.
 * (Same rationale as `IdentityRepository.ensurePersonalLocalOrg`: return the container rather than
 *  a "did I create it?" boolean, because a caller branching on "do X only on first creation" will
 *  inevitably appear, and first-creation is not observable under replay.)
 *
 * ⚠ 2026-08-16 human ruling, overriding Q-4②: the creator **automatically receives** the highest
 *   project role (facilitator + is_host). The original note "no grantProjectRole here" no longer
 *   applies -- instead of adding a separate port, `create()` writes an extra `project_memberships`
 *   row in the same transaction (see `PgProjectRepository.create()`), following the same
 *   "one method = one transaction boundary" rationale: callers should not be able to split
 *   "create project" and "grant creator role" into two steps.
 */
import type { z } from "zod";
import { project } from "@repo/contracts";
import type { OrgId } from "../../domain/org-id";
import type { OrgRole } from "../../domain/identity/roles";
import type { DurationTier, CategoryInitCount } from "../../domain/templates/apply-blueprint-init";
import type { ProjectKind, ProjectCreationProfile } from "../../domain/project/create-project-rules";

export interface CreateProjectCommand {
  readonly orgId: OrgId;
  readonly actorId: string;
  readonly name: string;
  readonly kind: ProjectKind;
  readonly courseTag?: string;
  readonly aidtCover?: string;
  readonly profile?: ProjectCreationProfile;
  /** null = blank creation (Q-1 C). ⚠ Six-category initialization is **skipped** rather than writing empty values, so no defaults are synthesized here. */
  readonly blueprintVersionId: string | null;
  /** Fingerprint computed by `domain/project/create-project-rules.ts`. The repository does not compute it itself -- computing in two places means two criteria. */
  readonly fingerprint: string;
  /**
   * BP-08 (2026-08-16 human ruling: minimal loop B) -- when non-null, writes an extra
   * `blueprint_bindings` row (`kind='project'`) in the same transaction to record that this
   * blueprint was applied.
   * ⚠ This iteration writes **no** `agenda_segments` (the "agenda segments" category of
   * six-category init): per-segment durations have no source (`KNOWN_CONTRACT_GAPS.P10`), and we
   * do not invent them here. The table/columns are already ready (`blueprint_bindings.kind` CHECK
   * already includes `'project'` from the BP-04/F179 migration), with zero new storage.
   */
  readonly blueprintBinding: { readonly blueprintId: string } | null;
}

export interface CreatedProject {
  readonly aidtCover?: string;
  readonly id: string;
  readonly kind: ProjectKind;
  readonly status: "active" | "archived";
  /**
   * false = this call was a **replay**, returning the previously created container.
   *
   * ⚠ It has no corresponding field in the response body (the contract `createProject.out` is
   *   `.strict()` and omits it). Its sole purpose is to make idempotency
   *   **assertable in tests**: if tests only assert "both calls return the same id", a buggy
   *   implementation that "inserts a new row each time with an id derived from name" would still
   *   pass while actually creating two rows.
   */
  readonly created: boolean;
  /**
   * BP-08: six-category initialization summary when `blueprintVersionId` is non-null, produced by
   * the same planner (`planSixCategoryInit`) as `getInitializationPreview` so all six category
   * counts match item-for-item (AC2).
   * ⚠ **Not included in the contract response body** -- `createProject.out` is `.strict()` with
   * four fields, and no new contract delta was filed to add fields in this iteration (scope kept
   * to minimal loop); exposed only in the application-layer return value for internal consumers
   * and tests. `undefined` on blank creation (`blueprintVersionId === null`).
   */
  readonly initialized?: readonly CategoryInitCount[];
}

/**
 * Read-only resolution port for BP-08 -- called by `createProject` before writing to decide
 * whether "this `blueprintVersionId` can be used to create a project". **Deliberately not** part
 * of `ProjectRepository`: this is a cross-bundle read (reading `blueprint_versions`/`blueprints`
 * from the `templates` bundle), unrelated to "how a project container is atomically written";
 * mixing them into one interface would couple both sides' `lint-permission-paths` exemptions.
 */
export type ResolveBlueprintReferenceOutcome =
  | {
      readonly kind: "ok";
      readonly blueprintId: string;
      /** Keys of design config items populated in this version's frozen snapshot (not the live draft -- snapshots do not drift, I-1). */
      readonly filledFacetKeys: readonly string[];
      /**
       * ⚠ Current value from the live `blueprints.duration_tier` table, **not** a tier from the
       * version snapshot -- version snapshots never froze duration tiers (`KNOWN_CONTRACT_GAPS.T15`,
       * 2026-08-16 human ruling: read from the live table in this iteration and register as a known
       * gap rather than pretending it is in the snapshot).
       */
      readonly tier: DurationTier;
    }
  /** Non-existent or unauthorized; indistinguishable so resource existence is not leaked (same discipline as the `templates` bundle). */
  | { readonly kind: "not-found" }
  /**
   * team-only and the caller is not in that team. ⚠ Currently system blueprints always have
   * `scope = org-wide` (BP-01 has no visibility write path yet), so this branch is **unreachable
   * today** -- it is still checked so orchestration does not need to be revisited when visibility
   * writes land (same precedent as `blueprint.controller.ts`'s `list()`).
   */
  | { readonly kind: "not-visible" }
  /** The passed version is archived, and this is a **new binding** (I-7 only allows existing bindings to continue instantiating). */
  | { readonly kind: "version-archived" };

export interface BlueprintReferenceRepository {
  resolve(
    orgId: OrgId,
    blueprintVersionId: string,
    actorOrgRole: OrgRole | null,
    actorTeamId: string | null,
  ): Promise<ResolveBlueprintReferenceOutcome>;
}

export const BLUEPRINT_REFERENCE_REPOSITORY = Symbol("BlueprintReferenceRepository");

/**
 * Partial failure during six-category writes (within this iteration's scope, the only possible
 * case is failure inserting the `blueprint_bindings` row, e.g. the blueprint was concurrently
 * deleted between resolution and write -- `23503` FK violation). The entire `create()` transaction
 * has already rolled back (no half-created project row left behind); the repository throws this
 * class and `create-project.ts` translates it to `INITIALIZATION_FAILED`.
 */
export class BlueprintBindingFailedError extends Error {
  constructor() {
    super("blueprint binding insert failed; transaction rolled back as a whole");
    this.name = "BlueprintBindingFailedError";
  }
}

export interface ProjectRepository {
  /**
   * **One transaction, two rows** (since BP-08, three rows when `blueprintVersionId` is non-null):
   * one `projects` row + one subtype table row + one replay table row + (optional) one `blueprint_bindings` row.
   *
   * Idempotency is guaranteed by **primary-key conflict** on the replay table, not check-then-write:
   * under concurrency, check-then-write lets both requests see "missing" and both write (same pitfall
   * noted on `ProjectReason.SEGMENT_ALREADY_ACTIVE`).
   */
  create(cmd: CreateProjectCommand): Promise<CreatedProject>;
}

export const PROJECT_REPOSITORY = Symbol("ProjectRepository");

/* ═══════════════════════ F122: Dedicated port for `listProjects` ═══════════════════════ */

/**
 * ⚠ **Deliberately not a second method on `ProjectRepository`** -- it is a separate interface,
 * file, and DI token.
 *
 * `pg-project-repository.ts` is allowlisted in `lint-permission-paths.mjs` with the verbatim
 * rationale "a WRITE path plus ONE echo of the caller's own request", and
 * `tests/project/create-project-idempotent.test.ts` pins that file to **at most one SELECT**.
 * Stuffing two list queries (at least two new SELECTs) into that file would render the "single
 * echo SELECT" assertion meaningless -- weakening assertions to accommodate new code instead of
 * making new code satisfy assertions. ⇒ Add a new repository and allowlist entry so each exemption
 * stands on its own.
 */
export interface ProjectListRow {
  readonly aidtCover?: string;
  readonly members?: readonly { userId: string; displayName: string; avatarArtifactId: string | null }[];
  readonly id: string;
  readonly name: string;
  readonly kind: ProjectKind;
  readonly status: "active" | "archived";
  /** Used by `domain/project/readonly-reason.ts` to derive the read-only reason; the response body itself does not expose org status. */
  readonly orgStatus: "active" | "disabled";
  /** Internal ordering only; null for legacy projects without recorded history. */
  readonly updatedAt: Date | null;
  /** 2026-08-16 (F185, delta): free-text project tags, defaulting to `[]`. */
  readonly tags: readonly string[];
}

export interface ListProjectsForActorQuery {
  readonly includeAidtCover?: boolean;
  readonly orgId: OrgId;
  readonly actorId: string;
}

export interface ProjectListRepository {
  listForActor(query: ListProjectsForActorQuery): Promise<readonly ProjectListRow[]>;
}

export const PROJECT_LIST_REPOSITORY = Symbol("ProjectListRepository");

/* ═══════════════════════ F119: Dedicated port for `advanceAgendaSegment` ═══════════════════════ */

/**
 * ⚠ **Deliberately not a third method on `ProjectRepository`**: same port-splitting rationale as
 * F122 -- this repository writes `agenda_segments`, not `projects`, so each `lint-permission-paths`
 * exemption stands on its own instead of coupling unrelated assertions in one file.
 */
export interface AgendaSegmentRow {
  readonly id: string;
  readonly workshopId: string;
  readonly ordinal: number;
  readonly title: string;
  readonly duration: number;
  readonly state: "pending" | "active" | "closed" | "skipped";
  readonly mergedInto: string | null;
  readonly agendaSegmentDefinitionId: string | null;
  readonly acceptedSources: readonly string[];
}

export interface AdvanceAgendaSegmentCommand {
  readonly orgId: OrgId;
  readonly workshopId: string;
  readonly segmentId: string;
  readonly actorId: string;
  /** Computed by `domain/project/advance-segment-outcomes.ts`; the repository does not decide terminal states itself. */
  readonly nextState: "closed" | "skipped";
  readonly mergedInto: string | null;
}

export interface AdvanceAgendaSegmentResult {
  /** The segment that was advanced/closed early/skipped/merged, with its terminal state applied. */
  readonly segment: AgendaSegmentRow;
  /**
   * The immediately following `pending` segment by `ordinal` that was set to `active`;
   * `null` if there is no next segment (this was the last segment in the workshop) -- **not** an
   * error, just the normal completion state.
   */
  readonly activatedNext: AgendaSegmentRow | null;
}

/** #627 write command for `createAgendaSegment` (UC-P6). `id` is omitted here -- generated by the repository, following `CreateProjectCommand`. */
export interface CreateAgendaSegmentCommand {
  readonly orgId: OrgId;
  readonly workshopId: string;
  readonly agendaSegmentDefinitionId: string | null;
  readonly ordinal: number;
  readonly title: string;
  readonly duration: number;
}

/**
 * #627: three-state outcome, same shape and rationale as `AddMemberOutcome` in `member-ports.ts` --
 * "workshop archived" is rejected by F124's RESTRICTIVE INSERT policy (`kernel_project_is_writable`,
 * `42501`), and "workshop not found" is rejected by the composite FK (`23503`); the repository
 * translates both driver errors into a discriminated union so the application layer never guesses
 * Postgres error codes.
 */
export type CreateAgendaSegmentOutcome =
  | { readonly kind: "created"; readonly row: AgendaSegmentRow }
  /** Workshop does not exist (`23503`). Follows `AddMemberOutcome.not-found`: does not expose existence distinctions. */
  | { readonly kind: "not-found" }
  /** Workshop is archived (`42501`, F124's `agenda_segments_project_archived_ins` policy). */
  | { readonly kind: "archived" };

export interface AgendaSegmentRepository {
  findById(orgId: OrgId, workshopId: string, segmentId: string): Promise<AgendaSegmentRow | null>;

  /**
   * Completes in a single transaction: ① set current segment to terminal state ② set the
   * immediately following `pending` segment (if any) to `active`.
   * ⚠ Step ② and F118's partial unique index `agenda_segments_one_active_per_workshop` are two
   *   sides of the same coin: when two concurrent `advance` calls try to activate the next
   *   segment, the index guarantees exactly one succeeds and the other gets `23505` -- the
   *   application layer translates it to `SEGMENT_ALREADY_ACTIVE`; the repository rethrows the
   *   driver error verbatim rather than swallowing it to invent semantics.
   */
  advance(cmd: AdvanceAgendaSegmentCommand): Promise<AdvanceAgendaSegmentResult>;

  /**
   * #627: creates a new segment with initial `state='pending'`. Does **not** pre-`SELECT` whether
   * the workshop exists or is archived -- same "do not re-check in the application layer"
   * discipline as `advance`: let the DB FK and F124 RESTRICTIVE policy decide in the same `INSERT`,
   * and only translate driver errors here. `id` is generated by the repository (`IdFactory`),
   * following `PgProjectRepository.create`.
   */
  create(cmd: CreateAgendaSegmentCommand): Promise<CreateAgendaSegmentOutcome>;

  /**
   * #853: `listAgendaSegments` (UC-P6, signed off in `project.ts` alongside `createAgendaSegment`
   * on the same table, but previously **never implemented** -- zero controllers, zero application
   * use cases repo-wide).
   * The gap was discovered in #853: without it, newly created segments (initially `pending`) are
   * invisible on every real read path (`getProjectOverview` only returns the `state='active'` row),
   * breaking the "create -> reload -> still there" loop. This closes an **implementation gap**, not
   * a design gap, under the same discipline as `create()` (which was closed the same way in #627).
   *
   * Returns **all** segments ordered by `ordinal` ascending (no state filter) -- the contract
   * `listAgendaSegments.out` is `z.array(AgendaSegment)` with no pagination or filter params, so
   * filtering out a subset would invent a rule not in the contract.
   */
  list(orgId: OrgId, workshopId: string): Promise<readonly AgendaSegmentRow[]>;
}

export const AGENDA_SEGMENT_REPOSITORY = Symbol("AgendaSegmentRepository");

/* ═══════════════════════ F123: Dedicated port for `getProjectOverview` ═══════════════════════ */

/**
 * ⚠ Same rationale as F122: not a third method on `ProjectRepository` or `ProjectListRepository`,
 * but a new interface, file, and DI token -- each of the three repositories has its own distinct
 * `lint-permission-paths` exemption rationale (see header of
 * `infrastructure/project/pg-project-overview-repository.ts`).
 *
 * Uses `z.infer<typeof project.X>` instead of hand-written literal types: the contract's
 * `AgendaSegment` / `WorkshopRoleCounts` are the single source of truth for these shapes (same as
 * `ProjectKind` in this file).
 */
export type OverviewAgendaSegment = z.infer<typeof project.AgendaSegment>;
export type OverviewRoleCounts = z.infer<typeof project.WorkshopRoleCounts>;

export interface ProjectSnapshotRow {
  readonly name: string;
  readonly kind: ProjectKind;
  readonly status: "active" | "archived";
}

export interface ProjectOverviewRepository {
  /** Three container identity fields: name / kind / status. Returns `null` if not found (consistent with existing missing-container handling). */
  getProjectSnapshot(orgId: OrgId, projectId: string): Promise<ProjectSnapshotRow | null>;

  /**
   * Current agenda segment -- at most one `state='active'` row per workshop (I-P44 partial unique
   * index), returning `null` if none. ⚠ Only call for `kind='workshop'` containers; caller checks kind.
   */
  getCurrentAgendaSegment(orgId: OrgId, workshopId: string): Promise<OverviewAgendaSegment | null>;

  /**
   * Headcount for each of the four project roles. ⚠ Only call for `kind='workshop'` containers;
   * when there are no members, all four counts are 0, not `null` -- "workshop exists with no
   * members" and "not a workshop" are distinct; only the latter produces `roleCounts: null`
   * (verbatim from `getProjectOverview.out` contract).
   */
  getWorkshopRoleCounts(orgId: OrgId, projectId: string): Promise<OverviewRoleCounts>;
}

export const PROJECT_OVERVIEW_REPOSITORY = Symbol("ProjectOverviewRepository");

/* ═══════════════════════ F124: Dedicated port for `archiveProject` / `unarchiveProject` ═══════════════════════ */

/**
 * ⚠ Deliberately not a fourth method on `ProjectRepository`, same rationale as F122/F123 --
 * `pg-project-repository.ts` is pinned to "only one `INSERT INTO projects`", whereas
 * archive/unarchive are `UPDATE`s; each `lint-permission-paths` exemption stands independently.
 *
 * ⚠ Rejecting archive while an agenda segment is active (U-2⑵) is performed inside the **same
 * repository call** as reading and updating status, rather than checking segments, then status,
 * then writing in the application layer -- check-then-write races with a concurrent request
 * advancing a segment to `active` (same race class noted on `SEGMENT_ALREADY_ACTIVE`). Wrapping
 * check + update in one transaction lets DB visibility rules prevent the intermediate state
 * "archived while a segment is still active".
 */
export type ArchiveOutcome =
  | { readonly kind: "archived"; readonly projectId: string }
  /** Container not found. Contract `archiveProject.err` has no NOT_FOUND; following `create-project.ts`'s
   *  precedent of mapping non-member and non-lead to the same code, application folds this into `ORG_ROLE_INSUFFICIENT`. */
  | { readonly kind: "not-found" }
  /** Already archived -- `PROJECT_ARCHIVED` in `archiveProject.err` exists for this case
   *  (the contract header rule "writing to an archived container" covers archiving again). */
  | { readonly kind: "already-archived" }
  /** U-2⑵ ruled "reject", but the error code is intentionally unnamed (`KNOWN_CONTRACT_GAPS.P7`).
   *  The application layer throws a local error **outside** `ProjectReason` (see
   *  `ProjectArchiveBlockedError` in `./errors.ts`); this repository simply reports the outcome truthfully. */
  | { readonly kind: "active-segment-exists" };

export type UnarchiveOutcome =
  | { readonly kind: "unarchived"; readonly projectId: string }
  | { readonly kind: "not-found" };

export interface ProjectArchiveRepository {
  /** Single call: read container status + check for any `active` agenda segment + set `archived` if eligible. */
  archive(orgId: OrgId, projectId: string): Promise<ArchiveOutcome>;

  /**
   * **Unconditionally idempotent** (same precedent as F22 `OrgLifecycleRepository.reactivate`):
   * unarchiving an already-`active` project returns its current state without error -- the
   * contract `unarchiveProject.err` has no "already active" code, and this repository does not invent one.
   */
  unarchive(orgId: OrgId, projectId: string): Promise<UnarchiveOutcome>;
}

export const PROJECT_ARCHIVE_REPOSITORY = Symbol("ProjectArchiveRepository");

/* ═══════════════════════ F185: Dedicated port for `updateProjectTags` (2026-08-16, delta) ═══════════════════════ */

/**
 * ⚠ Same port-splitting rationale as F122/F123/F124: `pg-project-repository.ts` allows only one
 * `INSERT INTO projects`, while this is `UPDATE ... SET tags`; each `lint-permission-paths`
 * exemption stands on its own.
 */
export type UpdateProjectTagsOutcome =
  | { readonly kind: "updated"; readonly projectId: string; readonly tags: readonly string[] }
  /** Container not found (including cross-org id). The contract **has** `PROJECT_NOT_FOUND` -- unlike
   *  `archiveProject` folding into `ORG_ROLE_INSUFFICIENT`, callers reaching here are already org
   *  `lead`/`admin` with management visibility over all org containers (same basis as the `managed`
   *  section), so revealing "this id does not exist in this org" crosses no visibility boundary. */
  | { readonly kind: "not-found" };

export interface ProjectTagsRepository {
  renameActiveProject(orgId: OrgId, projectId: string, name: string): Promise<{ id: string; name: string } | null>;
  /** Full replacement (not incremental patch); single `UPDATE ... RETURNING` writes and echoes. */
  updateTags(orgId: OrgId, projectId: string, tags: readonly string[]): Promise<UpdateProjectTagsOutcome>;
}

export const PROJECT_TAGS_REPOSITORY = Symbol("ProjectTagsRepository");

/* ═══════════════════════ #728 D4: `ThreadCard.subtitle` needs project name ═══════════════════════ */

/**
 * #728 D4 (2026-08-09 #831 human ruling D-3 option A: "only display hierarchy levels that actually exist") --
 * Thread card / thread header subtitle needs to show the **project name** (existing `ProjectRepository`
 * has only `create()`; same port-splitting rationale as F122/F123/F185: each distinct read need gets
 * its own dedicated port).
 *
 * ⚠ This is the first time the `chat` bundle reads `project` bundle data -- no chat use case
 *   crossed this boundary before. Reads only one field (`name`), not the full row or governance
 *   columns, keeping cross-boundary surface area minimal.
 */
export interface ProjectNameLookupPort {
  /** Returns `null` when not found (including cross-org id) -- caller (`listThreads`) leaves
   *  `subtitle` empty rather than synthesizing placeholder copy like "Unknown project". */
  findName(orgId: OrgId, projectId: string): Promise<string | null>;
}

export const PROJECT_NAME_LOOKUP = Symbol("ProjectNameLookupPort");
