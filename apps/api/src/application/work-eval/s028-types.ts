import type { TranscribedSegment } from "../../domain/recording/transcription-core";

export type Side = "us" | "them" | "unknown";
export type Framework = "MEDDICC" | "BANT" | "none";
export type CallType = "discovery" | "demo" | "negotiation" | "follow-up" | "unknown";
export type Absence = "post-meeting-trigger" | "seed-brief-not-importable" | "prep-not-run" | "not-supplied";
export type Input = {
  material: { kind: "recording-session"; sessionId: string } | { kind: "notes" | "attachment-transcript"; fileId: string; fileVersionId: string };
  locale: "zh-CN" | "en-US"; jurisdiction?: "CN" | "US"; workflowRunRef?: string; meetingPrepBriefRef?: string;
  claimedAccountId?: string; claimedOpportunityId?: string; callTypeHint?: Exclude<CallType, "unknown">;
  qualificationFramework?: Framework; briefAbsenceReason?: Exclude<Absence, "not-supplied">; maxDurationMin?: number;
};
export type S028Segment = Pick<TranscribedSegment, "status" | "lowConfidence"> & {
  id: string; text: string; channel: string; endMs?: number; companySelfIdentified?: boolean;
  speaker?: { id: string; kind: "tenant-member" | "external-contact" };
};
export type PrepBrief = {
  runId: string; meetingType?: CallType;
  objectives: { id: string; successSignal: string }[];
  questions: { id: string; text: string }[];
  priorCommitments: { id: string; owner: Side; text: string }[];
};
export type Opportunity = { accountId: string; opportunityId?: string; listed?: boolean; publicSector?: boolean;
  values?: { nextStep?: string; amount?: string; stage?: string; competitors?: string };
  stageGate?: { requiredDimensions: string[]; nextStage: string };
};
export type SalesCallArtifact =
  | { kind: "recording-session" | "attachment-transcript"; segments: S028Segment[]; durationMin?: number; consent?: "satisfied" | "denied" | "unverified" }
  | { kind: "brief"; brief: PrepBrief }
  | { kind: "crm"; opportunity: Opportunity };
export type SalesCallContext = { workflowRunRef?: string; framework?: Framework };
export type Line = { id: string; position: number; text: string; side: Side; channel: string; speakerId?: string; kind: "notes-line" | "segment" };
export type Evidence = Pick<Line, "kind" | "id"> & { quote: string };
export const evidence = (line: Line): Evidence => ({ kind: line.kind, id: line.id, quote: line.text });
