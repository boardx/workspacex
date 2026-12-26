/**
 * UC-P1 `createProject` -- **the single path in this repo for creating a project container** (Q-1 ruled C).
 *
 * ## "One path" is an assertable property, not a slogan
 *
 * It holds because of three things together; missing any one degrades it into a mere convention:
 *   1. Only one `INSERT INTO projects` write point (`infrastructure/project/pg-project-repository.ts`)
 *   2. Only one creation route (`POST /projects`)
 *   3. Org-role checking happens **inside this function**, not passed in by the caller
 * Item 3 is the easiest to get backwards: `inviteOrgMember` takes `actorOrgRole` as an input,
 * so the correctness of "who can invite" depends on **every** caller querying the DB first. Each
 * additional controller adds another chance to pass the wrong role, with nothing sounding an alarm.
 * => Here we take `actorId` and look up the role ourselves. Bypassing this gate requires bypassing
 *   the entire function, which assertions 1 and 2 catch immediately (`tests/project/create-project-atomic-two-rows.test.ts`).
 *
 * ## Two things deliberately NOT done (originally three; human ruling 2026-08-16 overturned #1, see below)
 *
 * 1. **No application-layer "org disabled" error code**. That is rejected by PG RESTRICTIVE policy
 *    (I-P28), asserted at the DB layer; adding an `if` here would be a second declaration of the same rule.
 * 2. **Do not invent per-segment agenda durations**. See the "BP-08" section below.
 *
 * ## Q-4 #2 overturned (human ruling 2026-08-16) -- creator automatically gets highest project role
 *
 * Old criterion (kept for archival context, no longer in effect): "grant the creator no project role",
 * so that the edge "lead has management rights on a self-created unjoined project without content read
 * rights" would remain testable. Human ruled directly: **the creator automatically receives the highest
 * role in the project** (`facilitator` + `is_host=true`) -- fixing the real-product usability issue
 * caused by `ADMIN_NOT_SUPERUSER` (edge D-18: creating a project and being locked out of it) without
 * bypassing D-18: the creator simply never starts in the "org-level actor with no project role" cell.
 *
 * Implemented in `PgProjectRepository.create()` (`infrastructure/project/pg-project-repository.ts`):
 * writes one extra `project_memberships` row in the **same transaction** as `projects`/subtype rows,
 * without opening a separate port (`ports.ts` header updated accordingly). The org-level management
 * override for Q-4 #2 in `member-authorization.ts` (#614) **does not need to be removed** -- it
 * covers the broader edge "lead/admin manages members of any project" (not just self-created ones);
 * this reversal only narrows the initial state of the "creator on their own project" cell.
 *
 * ## BP-08 (human ruling 2026-08-16: minimal loop B) -- `blueprintVersionId` changed from
 * "persisted as-is" to "actually validated and used"
 *
 * U-5 ruled B (retroactive apply, fill gaps only) governs **retroactive** application; how to report
 * invalid blueprints on creation previously had no spec (as noted in the old header of `create-project.ts`).
 * BP-08 filled that gap: the contract delta (`design-deltas/createproject-blueprint-error-codes/`,
 * human-confirmed 2026-08-16) added five error codes to `createProject.err` matching
 * `templates.TemplateError`, which this function validates and throws when `blueprintVersionId` is non-null.
 *
 * **Scope is narrower than literal "six-category initialization"** (minimal loop confirmed over two human rulings):
 *   - Permission rules **unchanged** -- still `canCreateProject`, NOT calling `templates`'s
 *     `applyBlueprintUseCase()` (which carries its own lead-only `canApplyBlueprint` check -- a
 *     different edge; we reuse its pure functions/repository, not its orchestration).
 *   - Tier reads the **live table's** current `duration_tier`, not a version snapshot (snapshots
 *     never froze tiers; `KNOWN_CONTRACT_GAPS.T15`).
 *   - The six-category initialization summary (`initialized`) still uses `planSixCategoryInit` with
 *     counts from the same source as `getInitializationPreview`, but **the only real write in this
 *     round is one `blueprint_bindings` row** (recording the fact of application; table/columns ready,
 *     zero new storage) -- the other five categories (agenda segments, etc.) do not materialize real
 *     rows yet since per-segment durations have no spec (`KNOWN_CONTRACT_GAPS.P10`).
 *
 * ## 🔴 `provenanceEventId` is not returned -- an **unresolved contract contradiction**, not an omission
 *
 * Contract `createProject.out` requires `provenanceEventId: z.string()` (non-empty), yet the shared
 * contract `provenance.ProvenanceEventType` has **no** "project created" type -- already registered
 * by the contract itself as `KNOWN_CONTRACT_GAPS.P3`.
 *
 * None of the three options is viable, so this function picks none:
 *   - Adding an enum member = **modifying a signed-off shared `provenance` bundle**, forbidden to agents (same precedent as P8);
 *   - Borrowing an existing type (`role-changed` is closest) = writing a semantically wrong record
 *     into an append-only audit stream whose entire value rests on every entry being truthful;
 *   - Fabricating a fake id = making the response match the contract while nothing is in the audit
 *     log -- the textbook shape of "all green but no-op".
 * => This function returns `{ id, kind, status }`, **missing one field**, and an assertion in
 *   `tests/project/create-project-atomic-two-rows.test.ts` pins this contradiction: as soon as
 *   `ProvenanceEventType` gains a project-lifecycle member, that assertion turns red and guides the
 *   next developer here to add the write and the field. Reported as-is to the sign-off owner; this
 *   feature does not take sides.
 */
import { project } from "@repo/contracts";
import { AidtCover } from "@repo/contracts/aidt-cover";
import type { z } from "zod";
import type { OrgId } from "../../domain/org-id";
import {
  canCreateProject,
  creationFingerprint,
  isProjectKind,
} from "../../domain/project/create-project-rules";
import { planSixCategoryInit } from "../../domain/templates/apply-blueprint-init";
import type { IdentityRepository } from "../identity/ports";
import { ProjectError } from "./errors";
import type { BlueprintReferenceRepository, CreatedProject, ProjectRepository } from "./ports";
import { BlueprintBindingFailedError } from "./ports";

export interface CreateProjectDeps {
  readonly repo: ProjectRepository;
  readonly identity: IdentityRepository;
  /**
   * BP-08: required whenever `blueprintVersionId` is non-null -- resolving this port is the only
   * place this function reads `templates` bundle data. Throws if omitted while `blueprintVersionId`
   * is non-null (never silently skips validation); see function body. Optional only to avoid
   * touching existing callers/tests for blank project creation.
   */
  readonly blueprintReference?: BlueprintReferenceRepository;
}

/** ⚠ `kind` accepts `string`, not `ProjectKind`: narrowing to the union would prevent INVALID_KIND from ever seeing an invalid value. */
export interface CreateProjectInput {
  readonly orgId: OrgId;
  readonly actorId: string;
  readonly name: string;
  readonly kind: string;
  readonly blueprintVersionId: string | null;
  readonly courseTag?: string;
  readonly aidtCover?: string;
  readonly profile?: z.infer<typeof project.ProjectCreationProfile>;
}

export async function createProject(
  deps: CreateProjectDeps,
  input: CreateProjectInput,
): Promise<CreatedProject> {
  // Validate kind first: an invalid kind shouldn't even cost a DB query for "who can create",
  // and it is independent of the caller -- placing it after role check would make INVALID_KIND visible only to leads.
  if (!isProjectKind(input.kind)) throw new ProjectError("INVALID_KIND");
  if (input.profile !== undefined && (!project.ProjectCreationProfile.safeParse(input.profile).success
      || input.kind !== "general" || input.blueprintVersionId !== null)) {
    throw new ProjectError("INVALID_CREATION_PROFILE");
  }

  const courseTag = input.courseTag === undefined ? undefined : project.AidtCourseTag.safeParse(input.courseTag);
  if (courseTag && (input.profile !== "aidt" || !courseTag.success)) throw new ProjectError("INVALID_CREATION_PROFILE");
  const cover = input.aidtCover === undefined ? undefined : AidtCover.safeParse(input.aidtCover);
  if (cover && (input.profile !== "aidt" || !cover.success)) throw new ProjectError("INVALID_CREATION_PROFILE");
  const metadata = {
    ...(courseTag?.success ? { courseTag: courseTag.data } : {}),
    ...(cover?.success ? { aidtCover: cover.data } : {}),
  };

  let orgRole: Awaited<ReturnType<IdentityRepository["findOrgMembership"]>>;
  try {
    orgRole = await deps.identity.findOrgMembership(input.actorId, input.orgId);
  } catch {
    // ⚠ If the decision service is unavailable, **always deny -- never degrade to allow** (contract `AUTH_SERVICE_UNAVAILABLE` verbatim).
    // Returning "allow for now, check later" in catch on this path would let anyone create projects.
    throw new ProjectError("AUTH_SERVICE_UNAVAILABLE");
  }

  // The creator receives the project role assigned by the repository.
  if (!canCreateProject(orgRole?.orgRole ?? null)) {
    throw new ProjectError("ORG_ROLE_INSUFFICIENT");
  }

  // BP-08: resolve `blueprintVersionId` before writing when non-null. Placed after `canCreateProject` --
  // "who can create" and "is the blueprint valid" are two independent gates; only worth a cross-bundle query after the first passes
  // (consistent with this function's ordering rationale: caller-independent checks shouldn't burn resources ahead of role checks,
  //  reversed here because the role check is cheaper and blocks most unauthorized requests earlier).
  let blueprintBinding: { readonly blueprintId: string } | null = null;
  let initialized: ReturnType<typeof planSixCategoryInit>["initialized"] | undefined;

  if (input.blueprintVersionId !== null) {
    if (deps.blueprintReference === undefined) {
      // Wiring error, not user input error -- in real deployments `kernel.module.ts` must inject this port.
      throw new Error("createProject: blueprintVersionId given but no BlueprintReferenceRepository wired");
    }
    const resolved = await deps.blueprintReference.resolve(
      input.orgId,
      input.blueprintVersionId,
      orgRole?.orgRole ?? null,
      orgRole?.teamId ?? null,
    );
    switch (resolved.kind) {
      case "not-found":
        throw new ProjectError("BLUEPRINT_NOT_FOUND");
      case "not-visible":
        throw new ProjectError("BLUEPRINT_NOT_VISIBLE");
      case "version-archived":
        throw new ProjectError("BLUEPRINT_VERSION_ARCHIVED");
      case "ok": {
        const plan = planSixCategoryInit(resolved.filledFacetKeys, resolved.tier);
        initialized = plan.initialized;
        blueprintBinding = { blueprintId: resolved.blueprintId };
        break;
      }
    }
  }

  let created: CreatedProject;
  try {
    created = await deps.repo.create({
      orgId: input.orgId,
      actorId: input.actorId,
      name: input.name,
      kind: input.kind,
      blueprintVersionId: input.blueprintVersionId,
      ...(input.profile === undefined ? {} : { profile: input.profile }),
      ...metadata,
      fingerprint: creationFingerprint({
        orgId: input.orgId,
        actorId: input.actorId,
        kind: input.kind,
        name: input.name,
        blueprintVersionId: input.blueprintVersionId,
        ...(input.profile === undefined ? {} : { profile: input.profile }),
        ...metadata,
      }),
      blueprintBinding,
    });
  } catch (e) {
    if (e instanceof BlueprintBindingFailedError) throw new ProjectError("INITIALIZATION_FAILED");
    throw e;
  }

  if (metadata.aidtCover) return { ...created, aidtCover: metadata.aidtCover };
  return initialized === undefined ? created : { ...created, initialized };
}
