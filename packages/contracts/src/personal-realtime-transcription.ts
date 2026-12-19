import {CreditRequiredBody} from "./billing-consumption";
/**
 * User-owned realtime transcription contract.
 *
 * This surface is deliberately independent from project recording. An organization is
 * still the tenant and billing boundary, but ownership is always the authenticated user;
 * none of these operations accepts a project id or a project-role failure code.
 */
import { z } from "zod";

export const PersonalTranscriptionStatus = z.enum(["idle", "recording", "failed"]);

const Name = z.string().trim().min(1).max(100);
const Tag = z.string().trim().min(1).max(20);
const Tags = z.array(Tag).max(5).refine(
  (tags) => new Set(tags).size === tags.length,
  { message: "Tags must be unique" },
);

export const PersonalTranscriptionSummary = z.object({
  sessionId: z.string(),
  name: Name,
  tags: Tags,
  status: PersonalTranscriptionStatus,
  durationMs: z.number().int().nonnegative(),
  createdAt: z.string(),
  updatedAt: z.string(),
}).strict();

export const PersonalTranscriptionDetail = PersonalTranscriptionSummary.extend({
  content: z.string(),
}).strict();

export const PersonalTranscriptionError = z.enum([
  "AUTH_REQUIRED",
  "ORG_MEMBERSHIP_REQUIRED",
  "VALIDATION_FAILED",
  "TRANSCRIPTION_NOT_FOUND",
  "CAPTURE_ALREADY_ACTIVE",
  "QUOTA_EXCEEDED",
  "ASR_NOT_CONFIGURED",
]);

export const RealtimeAsrStreamError = z.enum([
  "CREDIT_REQUIRED",
  "CREDIT_ACCOUNTING_UNAVAILABLE",
  "TICKET_INVALID",
  "TICKET_EXPIRED",
  "TICKET_USED",
  "NOT_TRANSCRIPTION_OWNER",
  "QUOTA_EXCEEDED",
  "ASR_NOT_CONFIGURED",
  "ASR_PROVIDER_UNAVAILABLE",
  "AUDIO_BACKPRESSURE",
  "START_TIMEOUT",
  "FINISH_TIMEOUT",
  "PROTOCOL_ERROR",
]);

const Term = z.string().trim().min(2).max(32)
  .regex(/^[\p{L}\p{N}][\p{L}\p{N}\p{M} ·-]*[\p{L}\p{N}\p{M}]$/u);

/** One literal replacement explicitly selected for finals on this capture only. */
export const PersonalTermCorrection = z.object({ from: Term, to: Term }).strict()
  .refine(({ from, to }) => from !== to, { message: "Terms must be different" });

/** Count and replace literal matches in the original text, preserving already-correct names. */
export function applyPersonalTermCorrection(
  text: string, { from, to }: z.infer<typeof PersonalTermCorrection>,
): { text: string; count: number } {
  if (!from || from === to) return { text, count: 0 };
  const parts: string[] = [];
  let count = 0;
  let cursor = 0;
  let target = to.includes(from) ? text.indexOf(to) : -1;
  let hit = text.indexOf(from);
  while (hit !== -1) {
    // Both searches only advance. A target may overlap another complete target.
    while (target !== -1 && target + to.length <= hit) target = text.indexOf(to, target + 1);
    if (target !== -1 && target < hit + from.length) {
      hit = text.indexOf(from, target + to.length);
      continue;
    }
    parts.push(text.slice(cursor, hit), to);
    count++;
    cursor = hit + from.length;
    hit = text.indexOf(from, cursor);
  }
  if (!count) return { text, count };
  parts.push(text.slice(cursor));
  return { text: parts.join(""), count };
}

export const RealtimeAsrClientEvent = z.discriminatedUnion("type", [
  z.object({ type: z.literal("start"), correction: PersonalTermCorrection.optional() }).strict(),
  z.object({ type: z.literal("stop") }).strict(),
]);

export const RealtimeAsrServerEvent = z.discriminatedUnion("type", [
  z.object({ type: z.literal("ready"), captureId: z.string() }).strict(),
  z.object({ type: z.literal("interim"), captureId: z.string(), text: z.string() }).strict(),
  z.object({
    type: z.literal("final"),
    captureId: z.string(),
    segmentId: z.string(),
    ordinal: z.number().int().positive(),
    text: z.string(),
    startMs: z.number().int().nonnegative(),
    endMs: z.number().int().nonnegative(),
  }).strict(),
  z.object({ type: z.literal("stopping"), captureId: z.string() }).strict(),
  z.object({
    type: z.literal("flow"),
    captureId: z.string(),
    state: z.enum(["normal", "slow"]),
    source: z.literal("upstream"),
    queuedMs: z.number().int().nonnegative(),
  }).strict(),
  z.object({ type: z.literal("completed"), captureId: z.string() }).strict(),
  z.object({
    type: z.literal("error"),
    captureId: z.string().nullable(),
    reason: RealtimeAsrStreamError,
    credit: CreditRequiredBody.optional(),
  }).strict(),
]);

export const REALTIME_ASR_AUDIO_FORMAT = {
  sampleRate: 16_000,
  channels: 1,
  encoding: "pcm16le",
  littleEndian: true,
} as const;

export const operations = {
  createPersonalTranscription: {
    method: "POST",
    path: "/recording/realtime-asr/sessions",
    in: z.object({ name: Name, tags: Tags }).strict(),
    out: PersonalTranscriptionSummary,
    err: ["AUTH_REQUIRED", "ORG_MEMBERSHIP_REQUIRED", "VALIDATION_FAILED"] as const,
  },
  listPersonalTranscriptions: {
    method: "GET",
    path: "/recording/realtime-asr/sessions",
    in: z.object({
      query: z.string().max(100).optional(),
      tag: Tag.optional(),
      sort: z.enum(["recent", "oldest"]).optional(),
      cursor: z.string().optional(),
    }).strict(),
    out: z.object({
      items: z.array(PersonalTranscriptionSummary),
      nextCursor: z.string().nullable(),
    }).strict(),
    err: ["AUTH_REQUIRED", "ORG_MEMBERSHIP_REQUIRED", "VALIDATION_FAILED"] as const,
  },
  listPersonalTranscriptionTags: {
    method: "GET",
    path: "/recording/realtime-asr/tags",
    in: z.object({}).strict(),
    out: z.object({ tags: z.array(Tag) }).strict(),
    err: ["AUTH_REQUIRED", "ORG_MEMBERSHIP_REQUIRED"] as const,
  },
  readPersonalTranscription: {
    method: "GET",
    path: "/recording/realtime-asr/sessions/:sessionId",
    in: z.object({ sessionId: z.string().min(1) }).strict(),
    out: PersonalTranscriptionDetail,
    err: ["AUTH_REQUIRED", "ORG_MEMBERSHIP_REQUIRED", "TRANSCRIPTION_NOT_FOUND"] as const,
  },
  updatePersonalTranscriptionContent: {
    method: "PATCH",
    path: "/recording/realtime-asr/sessions/:sessionId/content",
    in: z.object({ sessionId: z.string().min(1), content: z.string() }).strict(),
    out: PersonalTranscriptionDetail,
    err: [
      "AUTH_REQUIRED",
      "ORG_MEMBERSHIP_REQUIRED",
      "TRANSCRIPTION_NOT_FOUND",
      "CAPTURE_ALREADY_ACTIVE",
      "VALIDATION_FAILED",
    ] as const,
  },
  updatePersonalTranscriptionMetadata: {
    method: "PATCH",
    path: "/recording/realtime-asr/sessions/:sessionId",
    in: z.object({ sessionId: z.string().min(1), name: Name, tags: Tags }).strict(),
    out: PersonalTranscriptionSummary,
    err: ["AUTH_REQUIRED", "ORG_MEMBERSHIP_REQUIRED", "TRANSCRIPTION_NOT_FOUND", "CAPTURE_ALREADY_ACTIVE", "VALIDATION_FAILED"] as const,
  },
  stopPersonalTranscription: {
    method: "POST",
    path: "/recording/realtime-asr/sessions/:sessionId/stop",
    in: z.object({ sessionId: z.string().min(1), captureId: z.string().min(1).optional() }).strict(),
    out: PersonalTranscriptionSummary,
    err: ["AUTH_REQUIRED", "ORG_MEMBERSHIP_REQUIRED", "TRANSCRIPTION_NOT_FOUND"] as const,
  },
  deletePersonalTranscription: {
    method: "DELETE",
    path: "/recording/realtime-asr/sessions/:sessionId",
    in: z.object({ sessionId: z.string().min(1) }).strict(),
    out: z.object({ deleted: z.literal(true) }).strict(),
    err: ["AUTH_REQUIRED", "ORG_MEMBERSHIP_REQUIRED", "TRANSCRIPTION_NOT_FOUND"] as const,
  },
  issueRealtimeAsrTicket: {
    method: "POST",
    path: "/recording/realtime-asr/sessions/:sessionId/tickets",
    in: z.object({ sessionId: z.string().min(1) }).strict(),
    out: z.object({
      captureId: z.string(),
      ticket: z.string(),
      expiresAt: z.string(),
      websocketPath: z.string(),
    }).strict(),
    err: [
      "AUTH_REQUIRED",
      "ORG_MEMBERSHIP_REQUIRED",
      "TRANSCRIPTION_NOT_FOUND",
      "CAPTURE_ALREADY_ACTIVE",
      "QUOTA_EXCEEDED",
      "ASR_NOT_CONFIGURED",
    ] as const,
  },
} as const;

export const streamOperation = {
  path: "/recording/realtime-asr/sessions/:sessionId/captures/:captureId/stream",
  ticketQueryParameter: "ticket",
  captureQueryParameter: "captureId",
  audio: REALTIME_ASR_AUDIO_FORMAT,
  client: RealtimeAsrClientEvent,
  server: RealtimeAsrServerEvent,
  err: RealtimeAsrStreamError,
} as const;

export type Operations = typeof operations;
