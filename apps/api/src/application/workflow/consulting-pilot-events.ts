import type { PilotCommand, PilotEvent, PilotIntake, PilotLedger } from "@repo/contracts/consulting-pilot";
import type { Principal } from "../../domain/principal";

export const CONSULTING_PILOT_EVENTS = Symbol("consulting-pilot-events");

type ProjectScope = Principal & { projectId: string };
export type PilotEventScope = ProjectScope & { batchId: string };

export type PilotEventConflict = "batch_changed" | "sample_limit" | "sample_conflict" | "invalid_disposition";

export interface ConsultingPilotEvents {
  read(input: ProjectScope & { batchId?: string }): Promise<PilotLedger | null>;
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
