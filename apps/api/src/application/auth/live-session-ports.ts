/**
 * `LiveSessionRepository` -- persistence port for F16 (UC-1.3 R7).
 *
 * The three write methods correspond to the three events in I-12 / I-13 / I-14. Unlike `invite-link-ports.ts`
 * (which combines revoke branches via `linkId: null`), we deliberately split into two methods here:
 * `markSurvivesUntilStage` (single-link revoke, I-13) and `markImmediateEnd` (`[Reset All]`, I-14)
 * **update different columns** -- the former writes only `revoked_at` + `survives_until_stage_id` while the session
 * remains onsite; the latter additionally writes `ended_at`, removing the session from the check-in board immediately.
 * Merging them would either fork two SQL statements behind a boolean flag or share a WHERE clause prone to future drift.
 */
import type { Guarded } from "../security/permission-filter";
import type { OrgId } from "../../domain/org-id";

/* ─────────────────────────── Check-in Writeback ─────────────────────────── */

export interface CheckInInput {
  readonly orgId: OrgId;
  readonly projectId: string;
  readonly participantId: string;
  readonly linkId: string;
  readonly guestIdentityId: string;
  readonly groupId: string | null;
  /** Agenda stage ID at check-in time; `null` before 06-onsite-collaboration is wired (domain.md `LiveSession.enteredAtStageId`). */
  readonly currentStageId: string | null;
  readonly now: Date;
}

export interface LiveSessionRow {
  readonly sessionId: string;
  readonly participantId: string;
  readonly linkId: string;
  readonly groupId: string | null;
  readonly revokedAt: Date | null;
  readonly survivesUntilStageId: string | null;
  readonly endedAt: Date | null;
}

/* ─────────────────────────── Revoke: Two End States ─────────────────────────── */

export interface MarkSurvivesUntilStageInput {
  readonly orgId: OrgId;
  readonly projectId: string;
  /** Link IDs just revoked (always length 1 for single-link revoke). */
  readonly linkIds: readonly string[];
  readonly currentStageId: string | null;
  readonly now: Date;
}

export interface MarkSurvivesUntilStageResult {
  /** Number of affected onsite sessions marked "retained until end of this stage" -- i.e. `out.onsiteSessions`. */
  readonly affected: number;
  /** `null` when `affected === 0` (contract: no onsite sessions to retain => no stage applies). */
  readonly stageId: string | null;
}

export interface MarkImmediateEndInput {
  readonly orgId: OrgId;
  readonly projectId: string;
  readonly now: Date;
}

export interface MarkImmediateEndResult {
  readonly affected: number;
}

export interface LiveSessionRepository {
  /** Check-in writeback: repeated check-ins for the same roster entry (reconnect) hit the same live session without creating a duplicate. */
  checkIn(input: CheckInInput): Promise<LiveSessionRow>;
  /** I-13: single-link revoke -- onsite sessions under this link survive until the end of the current stage. */
  markSurvivesUntilStage(input: MarkSurvivesUntilStageInput): Promise<MarkSurvivesUntilStageResult>;
  /** I-14: `[Reset All]` -- all onsite sessions in this project end immediately. */
  markImmediateEnd(input: MarkImmediateEndInput): Promise<MarkImmediateEndResult>;
  /** For I-13 ordering assertions: reads back a single session's persisted state for `liveSessionWriteVerdict`. */
  get(orgId: OrgId, sessionId: string): Promise<LiveSessionRow | undefined>;
  /** Check-in board: onsite/total counts aggregated by group + per-person presence. Contains roster display fields => `Guarded`. */
  board(orgId: OrgId, projectId: string): Promise<Guarded<readonly CheckinGroupRow[]>>;
}

export interface CheckinRosterEntryRow {
  readonly alias: string;
  readonly attendance: "present" | "absent";
}

export interface CheckinLinkRow {
  readonly url: string;
  readonly qrPayload: string | null;
}

export interface CheckinGroupRow {
  readonly groupId: string;
  readonly title: string;
  readonly present: number;
  readonly total: number;
  readonly links: readonly CheckinLinkRow[];
  readonly roster: readonly CheckinRosterEntryRow[];
}

export const LIVE_SESSION_REPOSITORY = Symbol("LiveSessionRepository");
