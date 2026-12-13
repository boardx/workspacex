/**
 * `withdrawParticipantPhone` -- F14 (UC-1.2 R7): bring interviewee/participant phone numbers
 * into the withdrawal and deletion scope.
 *
 * ## D-13 minimal slice: this use case only **triggers**, it does not **execute**
 *
 * Contract semantics (I-34) list four things: (1) enqueue, (2) exit search within <=5 min,
 * (3) mark report segments stale, (4) physically delete within <=30 days and issue a receipt.
 * This use case only handles **triggering** (1) and (2) -- (2) sets
 * `project_participants.withdrawn_at` in the same transaction so F12's roster lookup immediately
 * stops seeing the row (see `joinByGroupLink` in `pg-invite-link-repository.ts`). The actual
 * cascade for (3) and (4) belongs to 22-files (T86) and 17-gov (UC-17.2); this use case neither
 * implements nor pretends to implement them -- `affectedReportSegments` honestly returns empty,
 * see return-value comment below.
 *
 * ## Idempotent replay vs conflict: two cases of "a ticket already exists"
 *
 * usecases.md states "idempotent replay: if already queued, return the same ticket without
 * re-queuing", while `err` also lists `WITHDRAWAL_IN_PROGRESS` (cross-use-case code defined in
 * domain.md/usecases.md as "target is in withdrawal/deletion queue and cannot be newly
 * referenced"). Seemingly contradictory, this implementation resolves it as:
 *   - Same `requestedBy` calling again => **is** a replay of the same intent => return the same
 *     ticket without error;
 *   - Different `requestedBy` targeting the same `participantId` => **not** a replay, a conflict
 *     from two distinct actors (e.g. participant already withdrew, facilitator initiates again)
 *     => `WITHDRAWAL_IN_PROGRESS`.
 * No formal ruling exists for this boundary; it is inferred from the meaning of idempotency
 * (replaying the same request vs distinct requests colliding on the same target) and documented
 * here for clarity.
 *
 * ## Why there is no `NOT_FOUND` code
 *
 * Contract `err` only has `WITHDRAWAL_IN_PROGRESS | NO_PROJECT_ROLE | AUTH_SERVICE_UNAVAILABLE`,
 * with no dedicated "not found". Same rationale as `NO_PROJECT_ROLE` in
 * `domain/auth/org-lifecycle.ts` (`NO_PROJECT_ROLE` and "project does not exist" share one
 * reason): a `participantId` absent from this project's roster means "this person has no role
 * in this project", so reusing `NO_PROJECT_ROLE` avoids creating an id-existence oracle.
 */
import { WITHDRAWAL_SLA_MS } from "@repo/contracts/org-admin";
import type { OrgId } from "../../domain/org-id";
import { OrgAdminError } from "./org-invite-errors";
import type { ParticipantWithdrawalRepository } from "./participant-withdrawal-ports";

export interface WithdrawParticipantPhoneDeps {
  readonly repo: ParticipantWithdrawalRepository;
}

export interface WithdrawParticipantPhoneInput {
  readonly orgId: OrgId;
  readonly projectId: string;
  readonly participantId: string;
  readonly requestedBy: "data-subject" | "facilitator";
  /** Contract layer already rejects `false` via `z.literal(true)`; asserting again here is defensive, not duplicating business rules. */
  readonly ackImpact: true;
  readonly now: Date;
}

export interface ReportSegmentRef {
  readonly kind: string;
  readonly id: string;
}

export interface WithdrawParticipantPhoneOutput {
  readonly queuedAt: string;
  readonly logicalRetireDeadline: string;
  readonly physicalDeleteDeadline: string;
  /**
   * ⚠ Honestly returns empty, not "not queried yet". Locating report segments referencing this
   *   person is the cascade engine's (T86) job -- this slice has no "participant -> report segment"
   *   reference table, and faking a non-empty result would be more misleading than an honest empty
   *   array (implying the cascade already ran). See "D-13 minimal slice" in file header and the
   *   responsibility split in `contracts/org-admin/domain.md`.
   */
  readonly affectedReportSegments: readonly ReportSegmentRef[];
}

export async function withdrawParticipantPhone(
  deps: WithdrawParticipantPhoneDeps,
  input: WithdrawParticipantPhoneInput,
): Promise<WithdrawParticipantPhoneOutput> {
  if (input.ackImpact !== true) {
    // Contract schema already prevents constructing false; this guards against callers bypassing the type system.
    throw new OrgAdminError("NO_PROJECT_ROLE");
  }

  const queuedAt = input.now;
  const logicalRetireDeadline = new Date(queuedAt.getTime() + WITHDRAWAL_SLA_MS.logicalRetire);
  const physicalDeleteDeadline = new Date(queuedAt.getTime() + WITHDRAWAL_SLA_MS.physicalDelete);

  const result = await deps.repo.register({
    orgId: input.orgId,
    projectId: input.projectId,
    participantId: input.participantId,
    requestedBy: input.requestedBy,
    queuedAt,
    logicalRetireDeadline,
    physicalDeleteDeadline,
  });

  if (result.kind === "not-found") throw new OrgAdminError("NO_PROJECT_ROLE");
  if (result.kind === "conflict") throw new OrgAdminError("WITHDRAWAL_IN_PROGRESS");

  const { ticket } = result;
  return {
    queuedAt: ticket.queuedAt.toISOString(),
    logicalRetireDeadline: ticket.logicalRetireDeadline.toISOString(),
    physicalDeleteDeadline: ticket.physicalDeleteDeadline.toISOString(),
    affectedReportSegments: [],
  };
}
