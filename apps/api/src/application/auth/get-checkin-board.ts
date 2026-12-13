/**
 * `GetCheckinBoard` (F16 / UC-1.3 R8) -- Grouping & check-in, live-session view.
 *
 * ⚠ **Admin view and live-session view share the same data** (usecases.md verbatim): no second
 *   table, no second read path. Facilitators, group leaders, and participants all refresh the
 *   exact same query.
 *
 * ## Why authz is NOT `decideInviteLinkManagement`
 *
 * That rule only allows facilitators (the bar for issuing/revoking links). The check-in board has
 * a broader bar -- usecases.md `pre` states verbatim "facilitator sees all, group leader sees own
 * group only, observer sees anonymized aggregates only"; all three roles can read, blocking only
 * people not in this project. => Use `decideCheckinBoardAccess` (`domain/auth/live-session.ts`).
 * Access control and content projection are two separate concerns: the former decides "can you read",
 * the latter (`projectForRole` below) decides "how much do you see".
 *
 * ## Group leader sees own group only: why filter here instead of in the repository
 *
 * The repository's `board()` returns the **full** `Guarded<CheckinGroupRow[]>` -- it does not know
 * who the caller is. "Group leader sees own group only" is **content projection**, separate from
 * `discloseDecided`'s "can you read" (same lesson from the `identity` bundle: row count read and
 * read permission must not be conflated into one check).
 * ⚠ "Observer sees anonymized aggregates only" is **not yet implemented here** -- the current
 *   projection gives observers the same shape as facilitators, because that shape already excludes
 *   phone numbers/tokens (I-16 is guaranteed by `CheckinGroupRow`'s field set, needing no extra
 *   stripping for observers). How narrow "aggregates" should be is `[TBD]`; this is a known
 *   undecided gap and this use case **will not guess** on the spec's behalf.
 */
import { decideCheckinBoardAccess } from "../../domain/auth/live-session";
import type { OrgId } from "../../domain/org-id";
import type { DecisionIdFactory } from "../identity/ports";
import { discloseDecided, isDisclosed } from "../security/permission-filter";
import { OrgAdminError } from "./org-invite-errors";
import type { CheckinGroupRow, LiveSessionRepository } from "./live-session-ports";

export interface GetCheckinBoardDeps {
  readonly liveSessions: LiveSessionRepository;
  readonly ids: DecisionIdFactory;
}

export interface GetCheckinBoardInput {
  readonly orgId: OrgId;
  readonly projectId: string;
  readonly actorId: string;
  readonly actorOrgRole: string | null;
  readonly actorTeamId: string | null;
  readonly actorProjectRole: string | null;
  readonly actorGroupId: string | null;
}

export interface GetCheckinBoardOutput {
  readonly groups: readonly CheckinGroupRow[];
  readonly overall: { readonly present: number; readonly total: number };
  /** false = degraded to polling, UI must display "non-realtime". See end of file. */
  readonly realtime: boolean;
}

function denied(reasonCode: string | null): never {
  throw new OrgAdminError(reasonCode === "NO_ORG_MEMBERSHIP" ? "NO_ORG_MEMBERSHIP" : "NO_PROJECT_ROLE");
}

/** Group leaders see only their own group; facilitators and other allowed roles see all (further observer narrowing is `[TBD]`, see file header). */
function projectForRole(
  groups: readonly CheckinGroupRow[],
  actorProjectRole: string | null,
  actorGroupId: string | null,
): readonly CheckinGroupRow[] {
  if (actorProjectRole !== "groupLead") return groups;
  return groups.filter((g) => g.groupId === actorGroupId);
}

export async function getCheckinBoard(
  deps: GetCheckinBoardDeps,
  input: GetCheckinBoardInput,
): Promise<GetCheckinBoardOutput> {
  const guarded = await deps.liveSessions.board(input.orgId, input.projectId);
  const decision = decideCheckinBoardAccess({
    decisionId: deps.ids.next(),
    orgRole: input.actorOrgRole,
    teamId: input.actorTeamId,
    projectRole: input.actorProjectRole,
    groupId: input.actorGroupId,
  });
  const out = discloseDecided(guarded, decision);
  if (!isDisclosed(out)) denied(decision.reasonCode);

  const groups = projectForRole(out.payload, input.actorProjectRole, input.actorGroupId);
  const overall = groups.reduce(
    (acc, g) => ({ present: acc.present + g.present, total: acc.total + g.total }),
    { present: 0, total: 0 },
  );

  /**
   * `realtime: false` -- always false, and **truthful rather than a placeholder** (same precedent as
   * F15 `revoke-invite-links.ts` handling `onsiteSessions`): this repo currently has no push channel
   * for this board, so the UI relies on polling. Flip to true once a real push channel is wired,
   * rather than letting the next developer infer from "always true" that push is already connected.
   */
  return { groups, overall, realtime: false };
}
