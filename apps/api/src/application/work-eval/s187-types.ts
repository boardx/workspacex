import type { ReplyArtifact } from "./s188-types";

export type Level = "P1" | "P2" | "P3" | "P4";
export type Category = "Bug" | "How-to" | "Feature request" | "Billing" | "Account" | "Integration" | "Security" | "Data" | "Performance";
export type Impact = { scope: "all-users" | "many-users" | "single-account" | "single-user";
  dataRisk: "none" | "exposure" | "loss-or-corruption"; workaround: "none" | "partial" | "full" };
export type Urgency = "hard-deadline" | "blocking" | "degrading" | "none";
export type Ticket = { ticketId: string; receivedAt: string; body: string; origin?: "uploaded";
  accountRef?: string; productVersion?: string; productAreaHint?: string };
type Candidate = { kind: "ticket" | "kb-article"; id: string; sourceRecordRef: string };
export type Input = { mode: "intake" | "single" | "batch-audit"; ticket?: Ticket; tickets?: Ticket[];
  policy: { policyVersion: string; priorityRuleTableRef?: string; routingTableRef?: string; slaPolicyRef?: string;
    workCalendarRef?: string; timeZone: string }; candidates?: Candidate[];
  clusterContext?: { clusterThreshold: number; windowHours: number }; accountTier?: string; locale: "zh-CN" | "en-US" };
export type Rule = { id: string; level: Level; scope?: Impact["scope"]; dataRisk?: Exclude<Impact["dataRisk"], "none"> | "any-risk";
  workaround?: Impact["workaround"][]; urgency?: Urgency };
export type SLATarget = { firstResponseBusinessHours: number; updateBusinessHours: number; resolutionBusinessHours?: number };
export type SupportArtifact =
  | ReplyArtifact
  | { kind: "ticket"; ticket: Ticket; accountTier?: string; area?: string; firstResponseAt?: string }
  | { kind: "candidate"; record: Candidate; runId: string; accountRef?: string; openedAt?: string;
      errorCode?: string; version?: string; area?: string }
  | { kind: "priority"; version: string; rules: Rule[] }
  | { kind: "routing"; version: string; routes: { category: Category; area: string; queue: string }[] }
  | { kind: "sla"; version: string; timeZone: string; hours: { start: string; end: string };
      tiers: Record<string, Partial<Record<Level, SLATarget>>> };
