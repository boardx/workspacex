/**
 * `ParticipantWithdrawalRepository` -- persistence port for F14 (UC-1.2 R7).
 *
 * ## Why "register withdrawal" is one method rather than "check then insert"
 *
 * Contract `WithdrawParticipantPhone` idempotent replay: "if already queued, return the same ticket
 * without re-queuing." Splitting into `find` + `create` would invite check-then-insert: if the
 * interviewee and facilitator request withdrawal for the same `participantId` concurrently, both
 * see "none" and both insert -- producing two tickets, two deadlines, and a non-unique `queuedAt`.
 * => Same discipline as 0025 `IssueInviteLink`: idempotency is a property of **a single write**,
 * delegated to the DB's unique index (migration `20260731165140_f14_interviewee_phone_withdrawal.sql`)
 * + `ON CONFLICT`.
 *
 * ## Why exclusion from search scope (I-34 #2) is not a method on this port
 *
 * "Exclude from search" lives on F12's read path (`AND withdrawn_at IS NULL` in
 * `JoinRepository.joinByGroupLink`'s roster lookup) -- search scope belongs to the queries other
 * use cases run, not a query owned by this port. This port only sets `withdrawn_at` inside the
 * same transaction, triggered within `register()`; see `pg-invite-link-repository.ts`.
 */
import type { OrgId } from "../../domain/org-id";

export interface RegisterWithdrawalInput {
  readonly orgId: OrgId;
  readonly projectId: string;
  readonly participantId: string;
  readonly requestedBy: "data-subject" | "facilitator";
  readonly queuedAt: Date;
  readonly logicalRetireDeadline: Date;
  readonly physicalDeleteDeadline: Date;
}

export interface WithdrawalTicket {
  readonly queuedAt: Date;
  readonly logicalRetireDeadline: Date;
  readonly physicalDeleteDeadline: Date;
  /** Whether this call created a new ticket; false = hit an existing ticket (idempotent replay). */
  readonly created: boolean;
  readonly requestedBy: "data-subject" | "facilitator";
}

export type RegisterWithdrawalResult =
  | { readonly kind: "ok"; readonly ticket: WithdrawalTicket }
  /** This `participantId` does not exist in this project's roster -- see `withdraw-participant-phone.ts` for mapping rationale. */
  | { readonly kind: "not-found" }
  /**
   * An in-flight ticket already exists with a different `requestedBy` -- not a replay of the same
   * request, but a conflicting claim from two different actors for the same target (e.g. interviewee
   * requested first, facilitator submits on their behalf). Unlike `revokeInviteLinks`, there is no
   * "first wins" rule here; simply report the conflict.
   */
  | { readonly kind: "conflict" };

export interface ParticipantWithdrawalRepository {
  register(input: RegisterWithdrawalInput): Promise<RegisterWithdrawalResult>;
}

export const PARTICIPANT_WITHDRAWAL_REPOSITORY = Symbol("ParticipantWithdrawalRepository");
