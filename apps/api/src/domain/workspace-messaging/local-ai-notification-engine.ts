/**
 * Local AI Comms Enhancement (Runtime 2.0), Friendly Notification Router & Multi-Org P2P Security
 *
 * Implements:
 * - Round 11: Local AI audio & inference capability router (Desktop Runtime 2.0 / Browser WebGPU / Fallback)
 * - Round 12: Local live captions, bilingual translation signaling & action item extractor
 * - Round 13: Local unread catch-up summary & context-aware smart replies with secret redaction
 * - Round 14: Friendly notification priority router, wraparound quiet hours, DND & 30s burst coalescing
 * - Round 15: Multi-org HMAC-SHA256 P2P room signaling ticket & sliding-window rate limiter
 */

import { createHmac, timingSafeEqual } from "node:crypto";

export interface LocalAiCommsPipelineInput {
  clientPlatform: "desktop" | "browser";
  hasLocalRuntime2: boolean;
  hasWebGpu: boolean;
  batteryPct: number;
  cpuLoadPct: number;
  privacyStrictLocalOnly: boolean;
}

export interface LocalAiCommsPipelinePlan {
  executionTier:
    | "desktop_local_runtime"
    | "browser_webgpu_local"
    | "hybrid_cloud_fallback"
    | "local_cpu_minimal";
  noiseSuppression: "local_rnnoise_gpu" | "web_audio_rnnoise_wasm" | "browser_native_ns";
  captionEngine: "local_whisper_cpp" | "browser_whisper_webgpu" | "local_vad_only" | "cloud_asr_fallback";
  summaryEngine: "local_llm_runtime" | "browser_slm_webgpu" | "local_extractive_rules" | "cloud_api_fallback";
  vadEnabled: boolean;
  aecEnabled: boolean;
  throttledForThermalOrBattery: boolean;
  cloudEgressBytes: number;
  estimatedCaptionLatencyMs: number;
  localBadgeLabel: string;
}

export function resolveLocalAiCommsPipeline(
  input: LocalAiCommsPipelineInput,
): LocalAiCommsPipelinePlan {
  const batteryPct = Math.max(0, Math.min(100, input.batteryPct));
  const cpuLoadPct = Math.max(0, Math.min(100, input.cpuLoadPct));
  const throttled = cpuLoadPct >= 85 || batteryPct <= 15;

  if (input.clientPlatform === "desktop" && input.hasLocalRuntime2) {
    return {
      executionTier: "desktop_local_runtime",
      noiseSuppression: "local_rnnoise_gpu",
      captionEngine: "local_whisper_cpp",
      summaryEngine: throttled ? "local_extractive_rules" : "local_llm_runtime",
      vadEnabled: true,
      aecEnabled: true,
      throttledForThermalOrBattery: throttled,
      cloudEgressBytes: 0,
      estimatedCaptionLatencyMs: 65,
      localBadgeLabel: throttled ? "Local AI · Eco Mode" : "Local AI · Runtime 2.0",
    };
  }

  if (input.hasWebGpu) {
    return {
      executionTier: "browser_webgpu_local",
      noiseSuppression: "web_audio_rnnoise_wasm",
      captionEngine: "browser_whisper_webgpu",
      summaryEngine: throttled ? "local_extractive_rules" : "browser_slm_webgpu",
      vadEnabled: true,
      aecEnabled: true,
      throttledForThermalOrBattery: throttled,
      cloudEgressBytes: 0,
      estimatedCaptionLatencyMs: 110,
      localBadgeLabel: "Local AI · Browser WebGPU",
    };
  }

  if (input.privacyStrictLocalOnly) {
    return {
      executionTier: "local_cpu_minimal",
      noiseSuppression: "web_audio_rnnoise_wasm",
      captionEngine: "local_vad_only",
      summaryEngine: "local_extractive_rules",
      vadEnabled: true,
      aecEnabled: true,
      throttledForThermalOrBattery: throttled,
      cloudEgressBytes: 0,
      estimatedCaptionLatencyMs: 90,
      localBadgeLabel: "Local AI · Strict Private",
    };
  }

  return {
    executionTier: "hybrid_cloud_fallback",
    noiseSuppression: "browser_native_ns",
    captionEngine: "cloud_asr_fallback",
    summaryEngine: "cloud_api_fallback",
    vadEnabled: true,
    aecEnabled: true,
    throttledForThermalOrBattery: throttled,
    cloudEgressBytes: 4096,
    estimatedCaptionLatencyMs: 280,
    localBadgeLabel: "Hybrid AI · Cloud Assisted",
  };
}

export interface LiveCaptionSegmentInput {
  speakerId: string;
  speakerName: string;
  text: string;
  confidence: number;
  language: string;
  targetTranslateLanguage?: string;
  timestampMs: number;
}

export interface LiveCaptionActionItem {
  ownerId: string;
  ownerName: string;
  summary: string;
}

export interface LiveCaptionSegmentResult {
  accepted: boolean;
  dropReason?: "empty_text" | "low_confidence";
  normalizedText: string;
  formattedLine: string;
  confidence: number;
  translationRequired: boolean;
  questionDetected: boolean;
  detectedActionItem: LiveCaptionActionItem | null;
}

const ACTION_PATTERN = /\b(action:|need to|will|todo:|follow up)\b|(待办|我来|负责|跟进)/i;

export function processLiveCaptionSegment(
  input: LiveCaptionSegmentInput,
): LiveCaptionSegmentResult {
  const normalizedText = input.text.replace(/\s+/g, " ").trim();
  const confidence = Math.round(Math.max(0, Math.min(1, input.confidence)) * 100) / 100;

  if (!normalizedText) {
    return {
      accepted: false,
      dropReason: "empty_text",
      normalizedText: "",
      formattedLine: "",
      confidence,
      translationRequired: false,
      questionDetected: false,
      detectedActionItem: null,
    };
  }

  if (confidence < 0.45) {
    return {
      accepted: false,
      dropReason: "low_confidence",
      normalizedText,
      formattedLine: "",
      confidence,
      translationRequired: false,
      questionDetected: false,
      detectedActionItem: null,
    };
  }

  const seconds = Math.floor(Math.max(0, input.timestampMs) / 1000);
  const mm = String(Math.floor(seconds / 60)).padStart(2, "0");
  const ss = String(seconds % 60).padStart(2, "0");
  const formattedLine = `[${mm}:${ss}] ${input.speakerName}: ${normalizedText}`;

  const translationRequired = Boolean(
    input.targetTranslateLanguage &&
      input.targetTranslateLanguage.toLowerCase() !== input.language.toLowerCase(),
  );
  const questionDetected = normalizedText.endsWith("?") || normalizedText.endsWith("？");
  const detectedActionItem = ACTION_PATTERN.test(normalizedText)
    ? {
        ownerId: input.speakerId,
        ownerName: input.speakerName,
        summary: normalizedText,
      }
    : null;

  return {
    accepted: true,
    normalizedText,
    formattedLine,
    confidence,
    translationRequired,
    questionDetected,
    detectedActionItem,
  };
}

export interface LocalUnreadMessageInput {
  authorName: string;
  body: string;
}

export interface LocalCatchUpResult {
  messageCount: number;
  participants: string[];
  bullets: string[];
  openQuestions: string[];
  actionItems: string[];
  smartReplies: string[];
  processedLocally: boolean;
}

const SECRET_REDACTION_PATTERN = /\b(sk-[A-Za-z0-9]{12,}|Bearer\s+[A-Za-z0-9._-]{16,})\b/gi;

function redactInlineSecrets(text: string): string {
  return text.replace(SECRET_REDACTION_PATTERN, "[REDACTED]");
}

export function synthesizeLocalCatchUpAndReplies(
  messages: readonly LocalUnreadMessageInput[],
  locale: "zh" | "en",
): LocalCatchUpResult {
  if (messages.length === 0) {
    return {
      messageCount: 0,
      participants: [],
      bullets: [],
      openQuestions: [],
      actionItems: [],
      smartReplies: [],
      processedLocally: true,
    };
  }

  const participants = Array.from(new Set(messages.map((m) => m.authorName)));
  const bullets: string[] = [];
  const openQuestions: string[] = [];
  const actionItems: string[] = [];

  for (const msg of messages) {
    const safeBody = redactInlineSecrets(msg.body.replace(/\s+/g, " ").trim());
    if (!safeBody) continue;
    if (bullets.length < 5) {
      bullets.push(`${msg.authorName}: ${safeBody}`);
    }
    if (safeBody.endsWith("?") || safeBody.endsWith("？")) {
      openQuestions.push(`${msg.authorName}: ${safeBody}`);
    }
    if (ACTION_PATTERN.test(safeBody)) {
      actionItems.push(`${msg.authorName}: ${safeBody}`);
    }
  }

  const smartReplies =
    locale === "zh"
      ? openQuestions.length > 0
        ? ["同意，按这个方案执行", "我稍后在语音里同步细节", "已收到，待办我来跟进"]
        : ["收到，谢谢同步", "同意这个方向", "需要拉个 5 分钟语音对齐吗？"]
      : openQuestions.length > 0
        ? ["Sounds good, let's proceed", "Jumping into the huddle now", "Got it, I'll follow up shortly"]
        : ["Thanks for the update", "Aligned on this plan", "Let's sync in a quick huddle"];

  return {
    messageCount: messages.length,
    participants,
    bullets,
    openQuestions,
    actionItems,
    smartReplies,
    processedLocally: true,
  };
}

export type FriendlyNotificationKind =
  | "huddle_ring"
  | "3d_knock"
  | "direct_mention"
  | "dm"
  | "thread_reply"
  | "channel_broadcast";

export interface FriendlyNotificationEvent {
  id: string;
  kind: FriendlyNotificationKind;
  channelId: string;
  senderName: string;
  preview: string;
  timestampMs: number;
  localHour: number;
}

export interface FriendlyNotificationPrefs {
  dndEnabled: boolean;
  quietHoursStartHour: number;
  quietHoursEndHour: number;
  mutedChannelIds: readonly string[];
  activeChannelId: string | null;
  tabFocused: boolean;
  allowUrgentBreakthroughDnd: boolean;
}

export interface FriendlyNotificationDecision {
  priority: "urgent" | "high" | "normal";
  deliverToast: boolean;
  playSound: boolean;
  incrementBadge: boolean;
  suppressionReason?: "active_channel_focused" | "channel_muted" | "dnd_active" | "quiet_hours";
  coalescedCount: number;
  coalescedSummary: string;
}

const BURST_COALESCE_WINDOW_MS = 30_000;

function isWithinQuietHours(hour: number, startHour: number, endHour: number): boolean {
  const h = ((Math.floor(hour) % 24) + 24) % 24;
  if (startHour === endHour) return false;
  if (startHour < endHour) {
    return h >= startHour && h < endHour;
  }
  // Wraparound overnight (e.g. 22:00 to 08:00)
  return h >= startHour || h < endHour;
}

export function routeFriendlyNotification(
  event: FriendlyNotificationEvent,
  prefs: FriendlyNotificationPrefs,
  recentChannelEvents: readonly FriendlyNotificationEvent[],
): FriendlyNotificationDecision {
  const priority: FriendlyNotificationDecision["priority"] =
    event.kind === "huddle_ring" || event.kind === "3d_knock"
      ? "urgent"
      : event.kind === "direct_mention" || event.kind === "dm"
        ? "high"
        : "normal";

  const recentSameChannel = recentChannelEvents.filter(
    (e) =>
      e.channelId === event.channelId &&
      event.timestampMs - e.timestampMs >= 0 &&
      event.timestampMs - e.timestampMs <= BURST_COALESCE_WINDOW_MS,
  );
  const coalescedCount = recentSameChannel.length + 1;
  const coalescedSummary =
    coalescedCount > 1
      ? `${event.senderName} and ${coalescedCount} new updates in #${event.channelId}`
      : `${event.senderName}: ${event.preview}`;

  if (prefs.tabFocused && prefs.activeChannelId === event.channelId) {
    return {
      priority,
      deliverToast: false,
      playSound: false,
      incrementBadge: false,
      suppressionReason: "active_channel_focused",
      coalescedCount,
      coalescedSummary,
    };
  }

  const isUrgent = priority === "urgent";
  const inQuietHours = isWithinQuietHours(
    event.localHour,
    prefs.quietHoursStartHour,
    prefs.quietHoursEndHour,
  );

  if (prefs.dndEnabled || inQuietHours) {
    if (isUrgent && prefs.allowUrgentBreakthroughDnd) {
      return {
        priority,
        deliverToast: true,
        playSound: true,
        incrementBadge: true,
        coalescedCount,
        coalescedSummary,
      };
    }
    return {
      priority,
      deliverToast: false,
      playSound: false,
      incrementBadge: true,
      suppressionReason: prefs.dndEnabled ? "dnd_active" : "quiet_hours",
      coalescedCount,
      coalescedSummary,
    };
  }

  if (prefs.mutedChannelIds.includes(event.channelId) && !isUrgent) {
    return {
      priority,
      deliverToast: false,
      playSound: false,
      incrementBadge: true,
      suppressionReason: "channel_muted",
      coalescedCount,
      coalescedSummary,
    };
  }

  const playSound = coalescedCount === 1 && (priority === "urgent" || priority === "high");

  return {
    priority,
    deliverToast: true,
    playSound,
    incrementBadge: true,
    coalescedCount,
    coalescedSummary,
  };
}

export const MAX_P2P_TICKET_TTL_MS = 900_000;

export interface P2pSignalingTicketInput {
  orgId: string;
  roomId: string;
  userId: string;
  nowMs: number;
  ttlMs: number;
}

export interface P2pSignalingTicket {
  orgId: string;
  roomId: string;
  userId: string;
  issuedAtMs: number;
  expiresAtMs: number;
  signature: string;
}

function signTicketPayload(
  orgId: string,
  roomId: string,
  userId: string,
  issuedAtMs: number,
  expiresAtMs: number,
  secret: string,
): string {
  const payload = `${orgId}:${roomId}:${userId}:${issuedAtMs}:${expiresAtMs}`;
  return createHmac("sha256", secret).update(payload).digest("hex");
}

export function issueP2pSignalingTicket(
  input: P2pSignalingTicketInput,
  secret: string,
): P2pSignalingTicket {
  const clampedTtl = Math.max(1_000, Math.min(MAX_P2P_TICKET_TTL_MS, Math.floor(input.ttlMs)));
  const issuedAtMs = Math.floor(input.nowMs);
  const expiresAtMs = issuedAtMs + clampedTtl;
  const signature = signTicketPayload(
    input.orgId,
    input.roomId,
    input.userId,
    issuedAtMs,
    expiresAtMs,
    secret,
  );
  return {
    orgId: input.orgId,
    roomId: input.roomId,
    userId: input.userId,
    issuedAtMs,
    expiresAtMs,
    signature,
  };
}

export interface P2pSignalingTicketVerifyContext {
  expectedOrgId: string;
  expectedRoomId: string;
  nowMs: number;
}

export interface P2pSignalingTicketVerifyResult {
  valid: boolean;
  userId?: string;
  reason?: "missing_secret" | "org_mismatch" | "room_mismatch" | "expired" | "invalid_signature";
}

export function verifyP2pSignalingTicket(
  ticket: P2pSignalingTicket,
  ctx: P2pSignalingTicketVerifyContext,
  secret: string,
): P2pSignalingTicketVerifyResult {
  if (!secret.trim()) {
    return { valid: false, reason: "missing_secret" };
  }
  if (ticket.orgId !== ctx.expectedOrgId) {
    return { valid: false, reason: "org_mismatch" };
  }
  if (ticket.roomId !== ctx.expectedRoomId) {
    return { valid: false, reason: "room_mismatch" };
  }
  if (ctx.nowMs > ticket.expiresAtMs) {
    return { valid: false, reason: "expired" };
  }

  const expectedSig = signTicketPayload(
    ticket.orgId,
    ticket.roomId,
    ticket.userId,
    ticket.issuedAtMs,
    ticket.expiresAtMs,
    secret,
  );

  const actualBuf = Buffer.from(ticket.signature, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (actualBuf.length !== expectedBuf.length || !timingSafeEqual(actualBuf, expectedBuf)) {
    return { valid: false, reason: "invalid_signature" };
  }

  return { valid: true, userId: ticket.userId };
}

export interface SignalingRateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterMs: number;
}

export function evaluateSignalingRateLimit(
  recentTimestampsMs: readonly number[],
  nowMs: number,
  options: { maxRequests?: number; windowMs?: number } = {},
): SignalingRateLimitResult {
  const maxRequests = Math.max(1, options.maxRequests ?? 60);
  const windowMs = Math.max(1_000, options.windowMs ?? 10_000);
  const cutoff = nowMs - windowMs;

  const active = recentTimestampsMs
    .filter((ts) => ts > cutoff && ts <= nowMs)
    .sort((a, b) => a - b);

  if (active.length >= maxRequests) {
    const oldestActive = active[0]!;
    const retryAfterMs = Math.max(1, oldestActive + windowMs - nowMs);
    return {
      allowed: false,
      remaining: 0,
      retryAfterMs,
    };
  }

  return {
    allowed: true,
    remaining: maxRequests - active.length,
    retryAfterMs: 0,
  };
}
