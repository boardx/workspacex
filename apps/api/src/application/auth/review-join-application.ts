/**
 * `ReviewJoinApplication` (F13 / UC-1.2 R4) -- facilitator approves or rejects a pending join application.
 *
 * Approval semantics: adds the phone number to the roster with the assigned groupId; the
 * participant enters on refresh (per usecases.md).
 * ⚠ "Write roster + mark application approved" completes in one repository transaction (partial
 *   success forbidden, same as F12).
 * ⚠ Reuses `invite-link-authz.ts` ("only this project's facilitator may manage") instead of
 *   duplicating the check -- shares the same `pre` as F15's four write use cases.
 */
import { newParticipantId } from "../../domain/auth/invite-link";
import type { OrgId } from "../../domain/org-id";
import { OrgAdminError } from "./org-invite-errors";
import { assertCanManageInviteLinks, type InviteLinkActor } from "./invite-link-authz";
import type { JoinApplicationRepository } from "./join-application-ports";

export interface ReviewJoinApplicationDeps {
  readonly repo: JoinApplicationRepository;
  readonly newParticipantId?: () => string;
  readonly now?: () => Date;
}

export interface ReviewJoinApplicationUseCaseInput extends InviteLinkActor {
  readonly orgId: OrgId;
  readonly applicationId: string;
  readonly decision: "approve" | "reject";
  /** Required when `decision = "approve"`. */
  readonly groupId: string | null;
}

export interface ReviewJoinApplicationOutput {
  readonly applicationId: string;
  readonly status: "approved" | "rejected";
}

export async function reviewJoinApplication(
  deps: ReviewJoinApplicationDeps,
  input: ReviewJoinApplicationUseCaseInput,
): Promise<ReviewJoinApplicationOutput> {
  assertCanManageInviteLinks(input);

  if (input.decision === "approve" && (input.groupId === null || input.groupId === "")) {
    // Contract allows groupId: null, but approval requires a groupId -- the same constraint is
    // backed by CHECK (status <> 'approved' OR group_id IS NOT NULL) in the migration; reject
    // early here instead of sending a write guaranteed to fail the CHECK constraint to Postgres.
    throw new OrgAdminError("PROJECT_ROLE_INSUFFICIENT");
  }

  const result = await deps.repo.review({
    orgId: input.orgId,
    applicationId: input.applicationId,
    actorId: input.actorId,
    decision: input.decision,
    groupId: input.decision === "approve" ? input.groupId : null,
    candidateParticipantId: (deps.newParticipantId ?? newParticipantId)(),
    now: (deps.now ?? (() => new Date()))(),
  });

  if (!result.ok) {
    // "Already processed" and "beaten by a concurrent facilitator" both map to `VERSION_CHANGED`,
    // because to the caller they mean the same thing: your action did not apply, refresh to see latest.
    if (result.reason === "not-found") throw new OrgAdminError("AUTH_SERVICE_UNAVAILABLE");
    throw new OrgAdminError("VERSION_CHANGED");
  }

  return { applicationId: result.grant.applicationId, status: result.grant.status };
}
