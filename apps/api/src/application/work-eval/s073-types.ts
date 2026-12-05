export const gateIds = [
  "G-STAKEHOLDER", "G-POSITIONING", "G-DOCS", "G-SUPPORT", "G-ROLLBACK", "G-METRICS", "G-PRICING-LEGAL",
  "G-CN-ICP", "G-CN-ALGO-FILING", "G-CN-PIPL", "G-US-CLAIMS", "G-US-ACCESSIBILITY", "G-US-PRIVACY",
] as const;
export type GateId = typeof gateIds[number];
export type Jurisdiction = "CN" | "US" | "other";
export type Regulated = "personal-info" | "minor" | "health" | "payment";
type Kind = "prd" | "issue" | "pr" | "release-note" | "design";
type EvidenceClaim = { evidenceId: string; gateId: GateId; ref: string; capturedAt: string };

export type Input = {
  launchName: string; changeRefs: { refId: string; kind: Kind; version: string }[]; targetDate: string;
  audience: { segments: string[]; estUserSharePct: number }; pricingChange: boolean; breaking: boolean;
  regulatedData: (Regulated | "none")[]; jurisdictions: Jurisdiction[]; evidence: EvidenceClaim[];
  positioningRef?: string; locale: "zh-CN" | "en-US"; mode?: "plan" | "readout"; readoutRef?: string;
};
export type Change = {
  changeId: string; userFacing: boolean; breaking: boolean; requiresMigration?: boolean; requiresForcedMigration?: boolean;
  billing?: "price-change" | "new-paid-tier"; changedPaths?: string[]; regulatedData?: Regulated[]; newJurisdiction?: boolean;
  publicWeb?: boolean; publicGenerativeAI?: boolean; publicRecommendation?: boolean; newDomain?: boolean;
  publicClaim?: boolean; safelyDeferrable?: boolean; gateIds?: GateId[]; dependsOn?: string[];
};
export type Measurement = { metric: string; definition: string; kind: "guardrail" | "activation" | "retention" | "exposure";
  baselineRef: string; threshold: number; operator: "at-least" | "at-most" };
export type EvidenceFact = {
  gateId: GateId; evidenceId: string; capturedAt: string; launchFingerprint: string;
  role: "owner" | "support" | "engineer" | "analytics" | "legal" | "compliance";
  kind: "stakeholder-signoff" | "positioning" | "docs" | "support-readiness" | "rollback-drill" | "metrics-plan" | "legal-signoff";
  changeIds?: string[]; signed?: boolean; ready?: boolean;
  checks?: { runbook?: boolean; ticketRouting?: boolean; exercised?: boolean; dataRestoreExercised?: boolean };
  measures?: Measurement[];
};
export type LaunchArtifact =
  | { kind: "change"; sourceKind: Kind; changes: Change[] }
  | { kind: "gate"; evidence: EvidenceFact }
  | { kind: "readout"; launchFingerprint: string; day: 1 | 7 | 30; observedAt: string;
      observations: (Measurement & { value: number })[]; corroboration?: { layer: "positioning" | "experience" | "alignment"; source: "interview" | "funnel" | "handoff-review" }[] };
export type LaunchContext = { workspaceRef: string; holidayWindows?: { start: string; end: string; jurisdiction: "CN" | "US" }[] };
export type ReadChange = Change & { refId: string; inScope: boolean; billingPathChanged: boolean };
export type Gate = { gateId: GateId; required: boolean; status: "pass" | "blocked" | "n/a"; evidenceIds: string[];
  missing?: string; blocksChangeIds?: string[] };
export type Tier = 1 | 2 | 3 | 4;
