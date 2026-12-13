/**
 * Check-in writeback (F16 / UC-1.3 R8) -- once a participant enters, their status on the
 * "Grouping & Check-in" board flips from absent to present.
 *
 * ## Why this is a standalone use case rather than part of `consumeInviteLink`
 *
 * `consumeInviteLink` (F15) stops at "exchanging a token for server-recorded grant values" and
 * creates **neither** `GuestIdentity` nor `project_memberships` -- those belong to F16/UC-1.2's
 * `JoinByGroupLink` (verbatim from its file header). `JoinByGroupLink` itself is not implemented
 * yet (a separate F12 task), but "check-in writeback" is explicitly named in F16's title and its
 * **write shape** does not depend on the rest of `JoinByGroupLink` -- it only needs "who, via which
 * link, into which group". This use case builds and directly tests that write surface now so
 * `JoinByGroupLink` can call it when it lands, rather than letting it fall through the crack
 * between two unlanded features.
 *
 * ## Idempotency: reconnecting after a drop creates no second "onsite" record
 *
 * A given roster entry has at most one `ended_at IS NULL` session per project at any time
 * (migration `live_sessions_onsite_participant_uniq`). The repository folds both "create" and
 * "hit existing" into a single write (same "idempotency is a property of one write" rationale as
 * `invite-link-ports.ts`), without check-then-insert here.
 */
import type { OrgId } from "../../domain/org-id";
import type { CheckInInput, LiveSessionRepository, LiveSessionRow } from "./live-session-ports";

export interface RecordCheckInDeps {
  readonly liveSessions: LiveSessionRepository;
  readonly now?: () => Date;
}

export interface RecordCheckInUseCaseInput {
  readonly orgId: OrgId;
  readonly projectId: string;
  readonly participantId: string;
  readonly linkId: string;
  readonly guestIdentityId: string;
  readonly groupId: string | null;
  /** Agenda stage id at entry time; pass `null` before 06-onsite-collab is wired (see `live-session-ports.ts`). */
  readonly currentStageId: string | null;
}

export async function recordCheckIn(
  deps: RecordCheckInDeps,
  input: RecordCheckInUseCaseInput,
): Promise<LiveSessionRow> {
  const now = (deps.now ?? (() => new Date()))();
  const checkInInput: CheckInInput = {
    orgId: input.orgId,
    projectId: input.projectId,
    participantId: input.participantId,
    linkId: input.linkId,
    guestIdentityId: input.guestIdentityId,
    groupId: input.groupId,
    currentStageId: input.currentStageId,
    now,
  };
  return deps.liveSessions.checkIn(checkInInput);
}
