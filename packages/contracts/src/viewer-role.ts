/**
 * Contract bundle `viewer-role` (phase-10 F02) — #3 API contract (**single source of truth**).
 *
 * `design-signoff.md` was signed off on 2026-08-20 (usamshen); phase coherence review
 * `design-coherence.md` passed the same day. Section #3 ("Supporting materials") of the sign-off
 * noted that this file did not yet exist and would be the first deliverable upon starting F02.
 *
 * ## Why not reuse `templates.getProjectGrouping`
 *
 * That endpoint serves `GroupingBlock` in `apps/web/components/project/tab-prep.tsx` (F950, prep
 * phase), where facilitator/groupLead/member are intentionally allowed to see the **full** group
 * roster (described in its header comment as an "internal collaboration view"). By contrast,
 * `tab-live.tsx` (live collaboration viewer switcher) requires **role-based narrowing**: groupLead
 * and member see only their own group, and observer sees no group (`viewer-role/domain.md`
 * invariants 2/3/4). Because those visibility semantics are mutually exclusive, sharing one
 * endpoint would break either legitimate access or security boundaries — hence a dedicated
 * read-only endpoint rather than reinventing the wheel.
 *
 * `Group` reuses the existing schema from `templates.ts` (same entity, no duplicate field definitions).
 */
import { z } from "zod";
import { ProjectRole } from "./identity";
import { Group } from "./templates";

/** Viewer option: `"stage"` = main stage / full room (visible to facilitator/observer); others = a specific group. */
export const ViewerOption = z.discriminatedUnion("kind", [
  z.object({ id: z.literal("stage"), kind: z.literal("stage"), label: z.string() }).strict(),
  z.object({ id: z.string(), kind: z.literal("group"), label: z.string(), group: Group }).strict(),
]);

export const operations = {
  /**
   * Authoritative server data source for the `tab-live.tsx` viewer switcher (`domain.md` invariant 1:
   * viewer visibility is decided once on the server; the frontend must never re-filter data locally
   * by role name).
   *
   * `in.requestedViewerId` is optional — pass it when switching to a specific viewer (`"stage"` or
   * a `groupId`); omit it to list the options allowed for the caller's role. Out-of-scope requests
   * (not in the returned `viewers` list) return `VIEWER_SCOPE_DENIED` (403), not a 200 with an
   * empty opaque response.
   */
  getViewerOptions: {
    method: "GET",
    path: "/projects/:projectId/viewer-options",
    in: z.object({ projectId: z.string(), requestedViewerId: z.string().optional() }).strict(),
    out: z
      .object({
        role: ProjectRole,
        viewers: z.array(ViewerOption),
        /** Top banner prompt text, tailored per role (not every role sees a full-access message). */
        promptText: z.string(),
      })
      .strict(),
    err: ["NO_PROJECT_ROLE", "VIEWER_SCOPE_DENIED", "DEPENDENCY_UNAVAILABLE"] as const,
  },
} as const;
