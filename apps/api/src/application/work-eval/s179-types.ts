export type Audience = "author-team" | "engineering-org" | "company-wide" | "customer-facing";
type DocType = "readme" | "api-reference" | "runbook" | "architecture" | "onboarding-guide" | "postmortem";
export type S179SourceKind = "code" | "config" | "schema" | "change-record" | "s011-graph" | "s177-record" | "decision-record" | "existing-doc" | "chat";

export interface Input {
  docType: DocType;
  audience: Audience;
  readerTask: string;
  subject: { name: string; scope: string };
  sources: Array<{ sourceId: string; kind: S179SourceKind; ref: string; version?: string; text?: string }>;
  postmortem?: { s177Ref: string; s011Ref: string };
  ownerHint?: string;
  locale: "zh-CN" | "en-US";
  asOf: string;
}

export interface TechnicalSource {
  kind: S179SourceKind;
  runId?: string;
  customerApproved?: boolean;
  appliesTo?: string;
  reviewBy?: string;
  graph?: {
    status: "confirmed" | "provisional" | "inconclusive";
    effectiveAudience: "analysis-team" | "org-internal" | "customer" | "regulator" | "unresolved";
    rootCauses: Array<{ nodeId: string; type: "occurrence" | "escape"; text: string; verificationSignal?: string }>;
    correctiveActionCandidates?: Array<{ candidateId: string; text: string }>;
    openQuestions?: string[];
  };
  incident?: { state: string; timelineEntries: number };
  api?: { endpoint: string; response: Record<string, string>; cursorField?: string };
  operation?: { environment: "dev" | "staging" | "prod"; destructive: boolean; rollbackRef?: string };
}

export interface TechnicalDocContext {
  runId: string;
  projectId: string;
  internalSystemNames: string[];
}
