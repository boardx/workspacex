/**
 * UC-P6 `createAgendaSegment` (#627, `usecases.md` UC-P6, contract
 * `packages/contracts/src/project.ts` `createAgendaSegment`).
 *
 * ## Signed for over a year without an implementation -- this fills an implementation gap, not a design gap
 *
 * The `agenda_segments` table (F118), contract (`project.ts:502`), and design-signoff (bundle
 * `project/design-signoff.md`, `status: confirmed`) were all in place; no controller had ever
 * wired `createAgendaSegment`. Even `apps/api/scripts/seed-fullstack-smoke.ts` noted the gap --
 * inserting a row directly via SQL with the comment "no product path can create an agenda segment".
 * See issue #627.
 *
 * ## Permission: `agendaSegment.create` is a newly added action verb; see analogy note in the matrix
 *
 * The UC-P6 table in `usecases.md` has **no "Permission" row** (unlike UC-P7) -- the signed-off
 * use case text is silent on who may create segments. As noted in `project-role-matrix.ts` for
 * `agendaSegment.create`, this is an implementer analogy from the same group (`bindTemplate`:
 * creating/binding segments is orchestration), not a human ruling. If a human decides the
 * permission should be broader, change that matrix row, not this file -- this file only calls
 * `authorize()` and never re-checks roles.
 *
 * ## Do not pre-check whether the workshop exists or is archived
 *
 * Same discipline as `advanceAgendaSegment`/`addProjectMember`: existence and archive checks are
 * enforced by the database in the write statement itself (composite FK / F124 RESTRICTIVE INSERT
 * policy); the repository translates driver errors into `CreateAgendaSegmentOutcome`, and this
 * function translates that into contract `err` codes without an extra read -- check-then-write
 * is a racy illusion under concurrency (also documented in `create-project.ts` and
 * `advance-agenda-segment.ts`).
 *
 * ## `ordinal` is caller-supplied; this function does not deduplicate or auto-sort
 *
 * Contract `in.ordinal` is required, and neither UC-P6 nor the F118 migration enforces unique
 * ordinals per workshop (no unique index) -- this function faithfully does not invent that
 * constraint and persists duplicate ordinals as given. If that is an unintended gap, it belongs
 * in `usecases.md`, not silently patched here.
 */
import { authorize, type AuthorizeDeps } from "../identity/authorize";
import type { OrgId } from "../../domain/org-id";
import { ProjectError } from "./errors";
import type { AgendaSegmentRepository, AgendaSegmentRow } from "./ports";

/** See file header "Permission" section. Literal present in the matrix; no new constant invented. */
export const CREATE_AGENDA_SEGMENT_ACTION = "agendaSegment.create" as const;

export interface CreateAgendaSegmentDeps {
  readonly auth: AuthorizeDeps;
  readonly segments: AgendaSegmentRepository;
}

export interface CreateAgendaSegmentInput {
  readonly userId: string;
  readonly orgId: OrgId;
  readonly workshopId: string;
  readonly agendaSegmentDefinitionId: string | null;
  readonly ordinal: number;
  readonly title: string;
  readonly duration: number;
}

export async function createAgendaSegment(
  deps: CreateAgendaSegmentDeps,
  input: CreateAgendaSegmentInput,
): Promise<AgendaSegmentRow> {
  const decision = await authorize(deps.auth, {
    userId: input.userId,
    orgId: input.orgId,
    projectId: input.workshopId,
    object: { kind: "project", id: input.workshopId },
    action: CREATE_AGENDA_SEGMENT_ACTION,
  });
  if (!decision.allowed) {
    throw new ProjectError(
      decision.reasonCode === "PROJECT_ROLE_INSUFFICIENT" ? "PROJECT_ROLE_INSUFFICIENT" : "NO_PROJECT_ROLE",
    );
  }

  const outcome = await deps.segments.create({
    orgId: input.orgId,
    workshopId: input.workshopId,
    agendaSegmentDefinitionId: input.agendaSegmentDefinitionId,
    ordinal: input.ordinal,
    title: input.title,
    duration: input.duration,
  });

  switch (outcome.kind) {
    case "not-found":
      // Same precedent as `addProjectMember`/`archiveProject`: a missing container and "you cannot
      // manage this container" must not use distinct rejections that leak whether a workshop exists.
      // Permissions were already checked above, so reaching here means the workshop id is bogus.
      // The contract `err` intentionally has no dedicated "not found" code -- reusing
      // `NO_PROJECT_ROLE` keeps the external rejection surface uniform.
      throw new ProjectError("NO_PROJECT_ROLE");
    case "archived":
      throw new ProjectError("PROJECT_ARCHIVED");
    case "created":
      return outcome.row;
  }
}
