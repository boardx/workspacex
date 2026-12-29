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

export const TranscriptionScenarioPreset = z.enum([
  "general_meeting",
  "user_interview",
  "workshop_brainstorm",
  "quick_memo",
]);

export const TranscriptSummaryTemplateId = z.enum([
  "executive_brief",
  "action_items",
  "decision_log",
  "interview_insights",
  "workshop_synthesis",
  "bilingual_summary",
]);

export const TranscriptCanvasTemplateId = z.enum([
  "mind_map",
  "affinity_diagram",
  "swot",
  "customer_journey",
  "action_board",
  "flowchart",
]);

export const PersonalTranscriptionSegment = z.object({
  segmentId: z.string().min(1),
  ordinal: z.number().int().positive(),
  speaker: z.string().min(1).max(80),
  text: z.string().min(1),
  startMs: z.number().int().nonnegative(),
  endMs: z.number().int().nonnegative(),
}).strict();

export const TranscriptInsightPriority = z.enum(["P0", "P1", "P2"]);

export const TranscriptRaidCategory = z.enum(["risk", "assumption", "issue", "dependency"]);

export const CitedTranscriptInsightItem = z.object({
  text: z.string().min(1),
  segmentId: z.string().min(1),
  timestampMs: z.number().int().nonnegative(),
  owner: z.string().max(80).optional(),
  category: z.enum(["bullet", "decision", "action", "risk", "question", "hmw"]).optional(),
  verbatimQuote: z.string().max(400).optional(),
  confidence: z.enum(["verified", "inferred"]).optional(),
  priority: TranscriptInsightPriority.optional(),
  dueWindow: z.string().max(80).optional(),
  raidCategory: TranscriptRaidCategory.optional(),
}).strict();

export const TranscriptTopicChapter = z.object({
  chapterId: z.string().min(1),
  title: z.string().min(1),
  summary: z.string().min(1),
  startMs: z.number().int().nonnegative(),
  endMs: z.number().int().nonnegative(),
  segmentId: z.string().min(1),
  segmentCount: z.number().int().positive(),
}).strict();

export const TranscriptCanvasNode = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  group: z.string().min(1),
  x: z.number(),
  y: z.number(),
  sourceSegmentId: z.string().optional(),
  timestampMs: z.number().int().nonnegative().optional(),
}).strict();

export const TranscriptCanvasEdge = z.object({
  from: z.string().min(1),
  to: z.string().min(1),
  label: z.string().optional(),
}).strict();

export const GeneratedTranscriptCanvas = z.object({
  templateId: TranscriptCanvasTemplateId,
  title: z.string().min(1),
  nodes: z.array(TranscriptCanvasNode),
  edges: z.array(TranscriptCanvasEdge),
  mermaid: z.string(),
}).strict();

export const TranscriptSkillDeliverable = z.object({
  skillId: z.string().min(1),
  skillName: z.string().min(1),
  title: z.string().min(1),
  markdown: z.string(),
  highlights: z.array(CitedTranscriptInsightItem),
  invocationHash: z.string().min(1),
  redactedPii: z.boolean(),
}).strict();

export const TranscriptExecutiveBrief = z.object({
  governingThought: z.string(),
  situation: z.string(),
  complication: z.string(),
  resolution: z.string(),
}).strict();

export const TranscriptFollowUpDraft = z.object({
  imMessage: z.string(),
  emailSubject: z.string(),
  emailBody: z.string(),
}).strict();

export const TranscriptMeetingDynamics = z.object({
  participationBalanceScore: z.number().min(0).max(100),
  balanceLabel: z.enum(["balanced", "moderate", "dominant", "solo"]),
  dominantSpeaker: z.string().nullable(),
  charsPerMinute: z.number().nonnegative(),
  estimatedMinutesSaved: z.number().nonnegative(),
}).strict();

export const TranscriptGovernanceProof = z.object({
  transcriptSha256: z.string().min(8),
  verifiedCitationsCount: z.number().int().nonnegative(),
  rejectedHallucinationsCount: z.number().int().nonnegative(),
  piiRedactedCount: z.number().int().nonnegative(),
  interimExcluded: z.literal(true),
  modelProvider: z.string(),
  modelId: z.string(),
  latencyMs: z.number().int().nonnegative(),
}).strict();

export const TranscriptGroundedQaAnswer = z.object({
  question: z.string().min(1),
  answer: z.string().min(1),
  citations: z.array(CitedTranscriptInsightItem),
  engine: z.enum(["llm", "deterministic"]),
}).strict();

export const PersonalTranscriptionSynthesisOutput = z.object({
  sessionId: z.string().min(1),
  mode: z.enum(["live_pulse", "full_summary", "skill_brief"]),
  engine: z.enum(["llm", "deterministic"]),
  cacheKey: z.string().min(1),
  isLiveSnapshot: z.boolean(),
  hasContent: z.boolean(),
  templateId: TranscriptSummaryTemplateId,
  totalDurationMs: z.number().int().nonnegative(),
  oneLineDigest: z.string(),
  executiveBrief: TranscriptExecutiveBrief,
  segments: z.array(PersonalTranscriptionSegment),
  chapters: z.array(TranscriptTopicChapter),
  bullets: z.array(CitedTranscriptInsightItem),
  decisions: z.array(CitedTranscriptInsightItem),
  actionItems: z.array(CitedTranscriptInsightItem),
  risks: z.array(CitedTranscriptInsightItem),
  openQuestions: z.array(CitedTranscriptInsightItem),
  hmwQuestions: z.array(CitedTranscriptInsightItem),
  followUpDraft: TranscriptFollowUpDraft,
  meetingDynamics: TranscriptMeetingDynamics,
  governance: TranscriptGovernanceProof,
  qaAnswer: TranscriptGroundedQaAnswer.nullable(),
  speakers: z.array(z.object({
    speaker: z.string().min(1),
    turns: z.number().int().nonnegative(),
    sharePct: z.number().min(0).max(100),
  }).strict()),
  canvas: GeneratedTranscriptCanvas,
  skillDeliverable: TranscriptSkillDeliverable.nullable(),
  markdown: z.string(),
  actionsCsv: z.string(),
  citationCoveragePct: z.number().min(0).max(100),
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
  synthesizePersonalTranscription: {
    method: "POST",
    path: "/recording/realtime-asr/sessions/:sessionId/synthesize",
    in: z.object({
      sessionId: z.string().min(1),
      mode: z.enum(["live_pulse", "full_summary", "skill_brief"]).default("full_summary"),
      templateId: TranscriptSummaryTemplateId.default("executive_brief"),
      canvasTemplateId: TranscriptCanvasTemplateId.default("mind_map"),
      scenario: TranscriptionScenarioPreset.optional(),
      skillId: z.string().min(1).max(120).optional(),
      skillName: z.string().min(1).max(120).optional(),
      skillInstructions: z.string().max(4000).optional(),
      redactPii: z.boolean().default(false),
      locale: z.enum(["zh-CN", "en-US"]).default("zh-CN"),
      question: z.string().trim().min(1).max(500).optional(),
      liveSegments: z.array(PersonalTranscriptionSegment).max(2000).optional(),
    }).strict(),
    out: PersonalTranscriptionSynthesisOutput,
    err: [
      "AUTH_REQUIRED",
      "ORG_MEMBERSHIP_REQUIRED",
      "TRANSCRIPTION_NOT_FOUND",
      "VALIDATION_FAILED",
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
