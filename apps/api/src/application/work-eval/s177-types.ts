export const eventKinds = ["impact-start", "detected", "declared", "mitigation-started", "mitigated", "root-cause-suspected", "comms-sent", "resolved", "other"] as const;
export type EventKind = typeof eventKinds[number];
export type S177State = "investigating" | "identified" | "mitigated" | "monitoring" | "resolved";
export type S177SourceKind = "alert" | "deploy-or-change" | "chat" | "ticket" | "monitoring-snapshot" | "status-page" | "postmortem-draft";
export type Declaration = { level: string; declaredBy: string; at: string };
export type Roles = { incidentCommander: string; communicationsLead: string; operationsLead: string };
export type Input = {
  mode: "live-update" | "timeline-rebuild"; incident: { incidentId: string; title: string; startedAtHint?: string };
  sources: { sourceId: string; kind: S177SourceKind; observedAt: string; ref: string; text?: string; structured?: Record<string, unknown> }[];
  policy?: { severityTableRef?: string; updateCadenceRef?: string; jurisdictionTableRef?: string };
  roles?: Partial<Roles>; declaredSeverity?: Declaration; audience?: "internal-responders" | "company" | "customers";
  previousRecordRef?: string; locale: "zh-CN" | "en-US"; timeZone: string; asOf: string;
};
export type Timeline = { at: string; originalTime: string; kind: EventKind; text: string; evidenceRef: string; confidence: "recorded" | "inferred" };
export type Impact = { who?: string; what?: string; scope?: string; scopeBand?: "all" | "some" | "limited";
  level?: "unavailable" | "degraded" | "minor"; core?: boolean; dataExposure?: "no" | "possible" | "confirmed" | "unknown" };
export type Event = {
  originalTime: string; kind: Exclude<EventKind, "declared">; confidence: Timeline["confidence"]; statement?: string;
  impact?: Impact; state?: S177State; approvedTransition?: boolean; verifiedStable?: boolean;
  suggestedMitigation?: "review-rollback" | "observe-guardrails" | "preserve-evidence" | "verify-impact";
  assessments?: { ruledOut?: string[]; openQuestions?: string[] };
};
export type IncidentArtifact =
  | { kind: "authority"; incidentId: string; roles: Partial<Roles>; verifiedDeclarations?: Declaration[]; privacySecurityIncident?: boolean;
      jurisdictions?: string[] }
  | { kind: "event"; incidentId: string; sourceKind: S177SourceKind; sourceId: string; entries: Event[] }
  | { kind: "severity"; levels: string[]; rules: { level: string; scopeBand?: Impact["scopeBand"]; impactLevel?: Impact["level"];
      core?: boolean; dataExposure?: Impact["dataExposure"] }[] }
  | { kind: "cadence"; minutesByLevel: Record<string, number> }
  | { kind: "jurisdiction"; obligations: { name: string; jurisdiction: string; durationText: string }[] }
  | { kind: "previous"; incidentId: string; state: S177State; asOf: string };
export type IncidentContext = { workspaceRef: string; activePrincipal?: string; incidentId: string };
export type ReadEvent = { ref: string; sourceKind: S177SourceKind; entry: Event; injected: boolean };
