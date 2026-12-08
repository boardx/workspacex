import { createHash } from "node:crypto";
import type { PilotAssessment, PilotCommand, PilotDecision, PilotDecisionInput, PilotEvent, PilotEvidence, PilotIntake, PilotLedger } from "@repo/contracts/consulting-pilot";
import type { Principal } from "../../domain/principal";

export const CONSULTING_PILOT_EVENTS = Symbol("consulting-pilot-events");

type ProjectScope = Principal & { projectId: string };
export type PilotEventScope = ProjectScope & { batchId: string };

export type PilotEventConflict = "batch_changed" | "sample_limit" | "sample_conflict" | "invalid_disposition" | "batch_stopped";

export interface ConsultingPilotEvents {
  read(input: ProjectScope & { batchId?: string }): Promise<PilotLedger | null>;
  assessment(input: ProjectScope & { batchId?: string }): Promise<PilotAssessment | null>;
  decide(input: PilotEventScope, command: PilotDecisionInput): Promise<PilotDecision | "not_found" | "not_reviewer" |
    "batch_changed" | "batch_stopped" | "evidence_changed" | "release_review_blocked">;
  record(input: PilotEventScope, command: PilotCommand): Promise<PilotEvent | PilotEventConflict | "not_found" | "not_reviewer">;
}

export function routePilotSample(sample: PilotIntake): Pick<PilotEvent, "kind" | "reason"> {
  if (sample.risk === "high") return { kind: "manual_required", reason: "high_risk" };
  if (!sample.policyRef) return { kind: "manual_required", reason: "missing_policy" };
  return { kind: "awaiting_review", reason: "policy_available" };
}

export function resolvePilotSample(kind: PilotEvent["kind"], command: Exclude<PilotCommand, PilotIntake>): Pick<PilotEvent, "kind" | "reason"> | null {
  if (kind === "awaiting_review" && command.action === "confirm_draft") return { kind: "draft_confirmed", reason: "review_confirmed" };
  if (kind === "manual_required" && command.action === "close_manual") return { kind: "manual_closed", reason: "manual_completed" };
  return null;
}

export function buildPilotEvidence(
  batchId: string, bindingId: string, events: readonly PilotEvent[], report: PilotEvidence["report"],
): PilotEvidence {
  const registered = events.filter(event => event.kind === "awaiting_review" || event.kind === "manual_required").length;
  const draftsConfirmed = events.filter(event => event.kind === "draft_confirmed").length;
  const manualRequired = events.filter(event => event.kind === "manual_required").length;
  const manualResolved = events.filter(event => event.kind === "manual_closed").length;
  return {
    digest: createHash("sha256").update(JSON.stringify([batchId, bindingId, events, report])).digest("hex"),
    registered, draftsConfirmed, manualRequired, manualResolved,
    pending: registered - draftsConfirmed - manualResolved, eventIds: events.map(event => event.id), report,
  };
}

export function releaseReviewGaps(evidence: PilotEvidence): PilotAssessment["releaseReviewGaps"] {
  const gaps: PilotAssessment["releaseReviewGaps"] = [];
  if (!evidence.registered || !evidence.draftsConfirmed) gaps.push("samples_missing");
  if (evidence.pending > 0) gaps.push("dispositions_open");
  if (!evidence.report) gaps.push("report_not_accepted");
  return gaps;
}
