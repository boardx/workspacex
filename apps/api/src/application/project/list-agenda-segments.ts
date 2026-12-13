/**
 * UC-P6 `listAgendaSegments` (#853, contract `packages/contracts/src/project.ts`, signed off alongside
 * `createAgendaSegment` on the same table).
 *
 * ## Signed off as long as `createAgendaSegment`, also never implemented
 *
 * #627 added the controller for `createAgendaSegment`, after which #853 discovered that newly created
 * segments start in `pending` (`create-agenda-segment.ts` / repository `create()`), while
 * `getProjectOverview` only returns the `state='active'` row -- leaving no real read path to see a
 * `pending` segment. Users could create one, yet it was **invisible** in the product, breaking the
 * "create → refresh → still there" loop. This file closes an implementation gap in the signed contract,
 * not a design gap (same as noted in `create-agenda-segment.ts`).
 *
 * ## Authorization: reuse `getProjectOverview`'s `read.published` rather than inventing a new action
 *
 * `usecases.md` UC-P6 likewise has no separate permission row for `listAgendaSegments`.
 * `read.published` is the **only read action shared by all four project roles** (including observer)
 * (`project-role-matrix.ts`: `facilitator`/`groupLead`/`member`/`observer` all include it) -- none of
 * the four roles can be denied for insufficient role, so only "no project role at all" is reachable
 * (contract `listAgendaSegments.err` is `["NO_PROJECT_ROLE","AUTH_SERVICE_UNAVAILABLE"]`: the former is
 * the layered denial thrown here, the latter is passthrough on identity service outage; `PROJECT_ROLE_INSUFFICIENT`
 * is absent because it is unreachable on this action). Sharing the same literal as `OVERVIEW_READ_ACTION`
 * in `get-project-overview.ts` is intentional: both ask "can you view published content in this project",
 * declared locally (no cross-bundle import) for the same reason as `BACKFLOW_READ_ACTION` in `list-backflow.ts`.
 *
 * ## Does not distinguish "workshop does not exist" from "no segments"
 *
 * Contract `out` is `z.array(AgendaSegment)` with no side-channel existence flag -- `authorize()` already
 * renders both "non-existent container" and "exists but you have no role" as `NO_PROJECT_ROLE` (matching
 * `get-project-overview.ts` for `snapshot === null`). No extra existence check is added; an empty array
 * from the repository is returned as a valid result.
 */
import { authorize, type AuthorizeDeps } from "../identity/authorize";
import type { OrgId } from "../../domain/org-id";
import { ProjectError } from "./errors";
import type { AgendaSegmentRepository, AgendaSegmentRow } from "./ports";

/** See file header "Authorization" section -- same literal as `OVERVIEW_READ_ACTION` in `get-project-overview.ts`. */
export const LIST_AGENDA_SEGMENTS_ACTION = "read.published" as const;

export interface ListAgendaSegmentsDeps {
  readonly auth: AuthorizeDeps;
  readonly segments: AgendaSegmentRepository;
}

export interface ListAgendaSegmentsInput {
  readonly userId: string;
  readonly orgId: OrgId;
  readonly workshopId: string;
}

export async function listAgendaSegments(
  deps: ListAgendaSegmentsDeps,
  input: ListAgendaSegmentsInput,
): Promise<readonly AgendaSegmentRow[]> {
  const decision = await authorize(deps.auth, {
    userId: input.userId,
    orgId: input.orgId,
    projectId: input.workshopId,
    object: { kind: "project", id: input.workshopId },
    action: LIST_AGENDA_SEGMENTS_ACTION,
  });
  if (!decision.allowed) {
    // All four roles hold `read.published`, so `PROJECT_ROLE_INSUFFICIENT` is unreachable on this action
    // (see `LIST_AGENDA_SEGMENTS_ACTION` comment) and absent from contract `err`; fold all denials into
    // `NO_PROJECT_ROLE`, following the same catch-all discipline as `createAgendaSegment`.
    throw new ProjectError("NO_PROJECT_ROLE");
  }

  return deps.segments.list(input.orgId, input.workshopId);
}
