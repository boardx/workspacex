/**
 * Admin-side read: invite link list (including **usage records**) and roster entries.
 *
 * ## Why this must exist now rather than "wait until the UI arrives"
 *
 * F15's `user_visible_behavior` includes "`invite_link.used_by` records the user and timestamp".
 * Writing a column nobody can read is equivalent to not recording it: `used_by` could stay NULL
 * forever while every write-path test stays green.
 * ⇒ "Being able to query **who used which link**" is this use case, asserted by `invite-onetime-used-by.test.ts`.
 *
 * ⚠ "Display location" (in roster row / under link card / audit log only) is `[TBD E]` in `domain.md`,
 *   **undecided**, and affects only the UI, not the data model (O-06 already closed the storage point).
 *   This returns the **data**, not that UI decision.
 *
 * ## Why `discloseDecided` instead of `disclose`
 *
 * Same shape as `exportOrganization`: an invite link has no `acl_bindings` row, so `authorize`
 * finds no binding, falls back to the permissive default scope, sees a non-null org role, and
 * allows **everyone in the org** -- including consultants not in the project, while the list
 * contains plaintext tokens. The rule lives in domain (`decideInviteLinkManagement`), and the
 * payload is unwrapped via `discloseDecided`.
 */
import { decideInviteLinkManagement } from "../../domain/auth/invite-link";
import type { OrgId } from "../../domain/org-id";
import type { DecisionIdFactory } from "../identity/ports";
import { discloseDecided, isDisclosed } from "../security/permission-filter";
import { OrgAdminError } from "./org-invite-errors";
import type {
  InviteLinkRepository,
  InviteLinkRow,
  ParticipantRosterRepository,
  ParticipantRow,
} from "./invite-link-ports";

export interface ListInviteLinksDeps {
  readonly repo: InviteLinkRepository;
  readonly ids: DecisionIdFactory;
}

export interface ListInviteLinksInput {
  readonly orgId: OrgId;
  readonly projectId: string;
  readonly actorId: string;
  readonly actorOrgRole: string | null;
  readonly actorTeamId: string | null;
  readonly actorProjectRole: string | null;
  readonly actorGroupId: string | null;
}

function decisionFor(deps: { ids: DecisionIdFactory }, input: ListInviteLinksInput) {
  return decideInviteLinkManagement({
    decisionId: deps.ids.next(),
    orgRole: input.actorOrgRole,
    teamId: input.actorTeamId,
    projectRole: input.actorProjectRole,
    groupId: input.actorGroupId,
  });
}

/** On denial, map the domain reasonCode verbatim to the contract code -- do not reinvent it here. */
function denied(reasonCode: string | null): never {
  throw new OrgAdminError(
    reasonCode === "NO_ORG_MEMBERSHIP"
      ? "NO_ORG_MEMBERSHIP"
      : reasonCode === "PROJECT_ROLE_INSUFFICIENT"
        ? "PROJECT_ROLE_INSUFFICIENT"
        : "NO_PROJECT_ROLE",
  );
}

export async function listInviteLinks(
  deps: ListInviteLinksDeps,
  input: ListInviteLinksInput,
): Promise<readonly InviteLinkRow[]> {
  const guarded = await deps.repo.list(input.orgId, input.projectId);
  const decision = decisionFor(deps, input);
  const out = discloseDecided(guarded, decision);
  if (!isDisclosed(out)) denied(decision.reasonCode);
  return out.payload;
}

export interface ListRosterDeps {
  readonly roster: ParticipantRosterRepository;
  readonly ids: DecisionIdFactory;
}

export async function listParticipantRoster(
  deps: ListRosterDeps,
  input: ListInviteLinksInput,
): Promise<readonly ParticipantRow[]> {
  const guarded = await deps.roster.list(input.orgId, input.projectId);
  const decision = decisionFor(deps, input);
  const out = discloseDecided(guarded, decision);
  if (!isDisclosed(out)) denied(decision.reasonCode);
  return out.payload;
}

/**
 * The two numbers for "9 / 12 confirmed".
 *
 * ⚠ Both numerator and denominator are computed from the **same read**, not two separate counts.
 *   If someone joins between two counts, the UI could display `13 / 12` -- the exact failure mode
 *   of "refreshes in real time with invitations and attendance".
 */
export function confirmedCounts(rows: readonly ParticipantRow[]): {
  readonly confirmed: number;
  readonly total: number;
} {
  return { confirmed: rows.filter((r) => r.confirmState === "confirmed").length, total: rows.length };
}
