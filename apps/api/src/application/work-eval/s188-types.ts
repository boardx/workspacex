export type Situation = "how-to" | "known-issue-update" | "outage-notice" | "bad-news" | "feature-decline" | "billing" | "post-escalation-progress" | "security-notice";
export type S188Locale = "zh-CN" | "en-US";
export type Channel = "email" | "chat" | "in-app" | "phone-note";
type FactSource = "resolution-record" | "kb" | "engineering-confirmed";
type DecisionKind = "refund" | "credit" | "exception" | "workaround";
export type Input = {
  mode: "reply" | "revise"; inbound: { messageId: string; channel: Channel; receivedAt: string; text: string };
  situationHint?: Situation; triageRef?: string; locale: S188Locale; recipientKind: "external-customer" | "internal-colleague";
  resolutionFacts?: { factId: string; statement: string; source: FactSource; sourceRecordRef: string }[];
  approvedDecisions?: { decisionId: string; kind: DecisionKind; approvedBy: string; sourceRecordRef: string }[];
  kbRefs?: { articleId: string; title: string; visibility: "public" | "internal" }[];
  disclosureGuidance?: { allowedTopics: string[]; blockedTopics: string[] };
  toneProfile?: "neutral" | "empathetic" | "firm-but-warm";
  previousDraft?: { draftId: string; editNotes: string };
};
type Localized = Partial<Record<S188Locale, string>>;
export type Wording = { terms: string[]; topic: string; internalText?: Localized; externalText?: Localized };
export type ReplyArtifact =
  | { kind: "reply-inbound"; messageId: string; customerRef: string; channel: Channel; receivedAt: string; text: string;
      situations?: Situation[]; disclosureTopics?: string[]; verifiedImpact?: Wording }
  | { kind: "reply-triage"; runId: string; customerRef: string; nextUpdateDueAt?: string; policyRef?: string }
  | { kind: "reply-fact"; customerRef: string; factId: string; source: FactSource; wording: Wording; backsCommitment?: boolean }
  | { kind: "reply-decision"; customerRef: string; messageId: string; decisionId: string; decisionKind: DecisionKind; approvedBy: string; wording: Wording }
  | { kind: "reply-article"; articleId: string; visibility: "public" | "internal"; url?: string; wording: Wording }
  | { kind: "reply-prior"; messageId: string; draftId: string; runId: string };

export type Slot = { slotId: string; source: "kb" | "triage" | "resolution-record" | "caller-supplied" | "unfilled"; text?: string };
export type Commitment = { text: string; authorizedBy: { kind: "approved-decision" | "sla-policy" | "resolution-fact"; ref: string } };
export type Ask = { askId: string; disposition: "answered" | "cannot-answer-yet" | "declined"; reason?: string; nextTimeBy?: string };
export type Note = { kind: "unfilled-slot" | "removed-content" | "next-step"; text: string };
