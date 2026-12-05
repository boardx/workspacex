export type S193SourceKind = "ticket" | "call-transcript" | "email" | "survey" | "interview" | "cancellation-reason" | "meeting-note";
export type S193Segment = {
  segmentId: string; accountId: string; sourceKind: S193SourceKind; sourceRecordRef: string;
  speakerSide: "customer" | "us" | "unknown"; evidenceKind: "verbatim-spoken" | "verbatim-written" | "reported-speech" | "inferred";
  text: string; observedAt: string; consentMarker?: "granted" | "unknown" | "revoked";
};
export type Input = {
  mode: "account" | "portfolio"; window: { start: string; end: string };
  scope: { accountIds?: string[]; segment?: string }; segments: S193Segment[]; previousWindowRef?: string;
  accountWeights?: { accountId: string; sourceRecordRef: string; arr: { amount: number; currency: string } }[];
  thresholds?: { minAccounts?: number; minTrendN?: number }; locale: "zh-CN" | "en-US";
};
export type Driver = "price" | "product-gap" | "product-quality" | "service-support" | "competitor" | "business-change" | "onboarding" | "other";
export type VocArtifact =
  | { kind: "voc-scope"; actorId: string; accounts: string[]; segments: { key: string; accounts: string[] }[]; allowArrFor: string[] }
  | { kind: "voc-segment"; data: S193Segment; analysisAllowed: boolean; quoteRedacted: boolean; evidenceEventRef: string }
  | { kind: "voc-weight"; accountId: string; amount: number; currency: string }
  | { kind: "voc-previous"; actorId: string; mode: Input["mode"]; segment: string; explicitAccountIds?: string[];
      window: Input["window"]; accounts: string[]; channels: S193SourceKind[]; themes: { id: string; accounts: string[] }[] };
export type Evidence = Extract<VocArtifact, { kind: "voc-segment" }>;
