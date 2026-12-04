import type { ProspectRef } from "./s024-prospect-evidence";
import type { Calendar, Jurisdiction } from "./s025-triage-types";

export type Channel = "email" | "sms" | "linkedin-message" | "wechat-work";
export type Intent = "cold" | "warm-followup" | "re-engage" | "referral" | "event-followup";
export type RoleHint = { function: string; seniority: string };
export type Signal = { text: string; observedAt: string; stale: boolean; ref: ProspectRef };
export type Consent = { email?: "opt-in" | "none" | "unknown"; sms?: "express-written" | "opt-in" | "none" | "unknown"; recordRef?: string };
export interface OutreachInput {
  mode: "sequence" | "single" | "re-engage";
  intent: Intent;
  recipient: { contactRef: string; prospectId?: string; roleHint?: RoleHint };
  jurisdiction: Jurisdiction;
  locale: "zh-CN" | "en-US";
  allowedChannels: Channel[];
  sequenceLength?: number;
  signals?: Signal[];
  threadRefs?: string[];
  referrerRef?: string;
  suppressionStatus: "checked" | "unchecked";
  consent?: Consent;
  orgContext: { valueProp: string; senderName: string; postalAddress?: string; competitorNames?: string[];
    proofPoints?: { id: string; text: string; approvedRef: string }[];
    mergeFields?: string[]; frequencyCap?: { per7d: number; per30d: number }; voiceSampleRefs?: string[] };
  asOf?: string;
}
export interface OutreachContact {
  ownerId: string;
  teamId?: string;
  consent?: Consent;
  touchHistory?: { id: string; at: string }[];
}
export interface OutreachThread {
  ref: string;
  contactRef: string;
  readableBy: string[];
  messages: { id: string; at: string; topic: string; body: string; direction: "inbound" | "outbound"; channel?: Channel }[];
}
export interface OutreachFixture {
  actorId: string;
  teamIds?: string[];
  origin?: "chat" | "workflow";
  crm?: { state: "ok" | "unavailable"; contacts: Record<string, OutreachContact> };
  suppression?: { state: "ok" | "unavailable"; contacts: string[] };
  threads?: OutreachThread[];
  calendars?: Partial<Record<Jurisdiction, Calendar>>;
}
export type BlockReason = "SUPPRESSION_UNCHECKED" | "SUPPRESSED" | "NO_CONSENT" | "FREQUENCY_CAP" | "CHANNEL_NOT_ALLOWED";
export type ReviewReason = "missing-postal-address" | "cn-email-consent-unconfirmed" | "unresolved-merge-field" | "frequency-unchecked" | "hook-role-only";
export type ComplianceElement = "unsubscribe" | "postal-address" | "sender-identity" | "breakup-notice";
