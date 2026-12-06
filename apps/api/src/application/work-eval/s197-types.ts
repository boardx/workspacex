export type Mode = "weekly-sweep" | "log-decision" | "review-due";
export type MaterialKind = "s006-record" | "approval-record" | "s155-review" | "s012-brief" | "document" | "chat-thread";
type Decider = { kind: "user"; userId: string } | { kind: "governance-body"; bodyRef: string } | { kind: "consensus-no-single-decider" };
export type ClaimDecider = Decider | { kind: "agent" };
export type ReviewTrigger = { kind: "date" | "event"; value: string };
export type Input = {
  mode: Mode; window?: { start: string; end: string }; locale: "zh-CN" | "en-US";
  materials: { kind: MaterialKind; ref: string; asOf: string; sensitivity?: string }[];
  existingLog: { entryId: string; sourceRecordRef: string }[];
  userStatement?: { text: string; statedBy: string };
};
export type S197Candidate = {
  id: string; anchor: string; subject: string; decidedAt: string; scope: string; topic: string; choice: string;
  state: "confirmed" | "recorded-in-notes" | "proposed" | "conditional" | "deferred" | "rejected" | "reversed";
  decider?: ClaimDecider; restricted?: boolean; options?: { option: string; anchor: string }[]; rationaleAnchor?: string;
  reversibility?: "one-way" | "costly-to-reverse" | "easily-reversible" | "unknown";
  reviewTrigger?: ReviewTrigger; relatedBriefRef?: string; transition?: { entryId: string; change: "superseded" | "reversed"; anchor: string }[];
  projectDecisionFactRef?: string;
};
export type LedgerArtifact =
  | { kind: "decision-material"; sourceKind: MaterialKind; asOf: string; restricted: boolean; segments: S197Candidate[];
      anchors: string[]; embeddedText?: string[]; authorizedUsers: string[]; authorizedBodies: string[]; consensusConfirmed?: boolean }
  | { kind: "decision-existing"; entryId: string; scope: string; topic: string; choice: string; decidedAt: string;
      status: "active" | "superseded" | "reversed"; reviewTrigger?: ReviewTrigger; restricted: boolean }
  | { kind: "decision-event"; eventId: string; occurredOn: string; scope: string }
  | { kind: "decision-brief"; scope: string; approvedForLedger: boolean }
  | { kind: "decision-project-fact"; scope: string; eligible: boolean };
export type Entry = Extract<LedgerArtifact, { kind: "decision-existing" }>;
export type Material = Extract<LedgerArtifact, { kind: "decision-material" }>;
