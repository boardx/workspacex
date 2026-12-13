import { describe, expect, it } from "vitest";
import {
  resolveLocalAiCommsPipeline,
  processLiveCaptionSegment,
  synthesizeLocalCatchUpAndReplies,
  routeFriendlyNotification,
  issueP2pSignalingTicket,
  verifyP2pSignalingTicket,
  evaluateSignalingRateLimit,
  type FriendlyNotificationEvent,
  type FriendlyNotificationPrefs,
} from "../../src/domain/workspace-messaging/local-ai-notification-engine";

describe("Round 11 (11 issues): Local AI Audio Enhancement & Runtime 2.0 Capability Router", () => {
  it("R11-01: selects full Desktop Local AI (RNNoise + Local Whisper + Local LLM) on Desktop with NPU/GPU", () => {
    const plan = resolveLocalAiCommsPipeline({
      clientPlatform: "desktop",
      hasLocalRuntime2: true,
      hasWebGpu: true,
      batteryPct: 80,
      cpuLoadPct: 35,
      privacyStrictLocalOnly: false,
    });
    expect(plan.executionTier).toBe("desktop_local_runtime");
    expect(plan.noiseSuppression).toBe("local_rnnoise_gpu");
    expect(plan.captionEngine).toBe("local_whisper_cpp");
    expect(plan.summaryEngine).toBe("local_llm_runtime");
    expect(plan.cloudEgressBytes).toBe(0);
  });

  it("R11-02: selects Browser WebGPU WASM tier when running in modern Browser without Desktop sidecar", () => {
    const plan = resolveLocalAiCommsPipeline({
      clientPlatform: "browser",
      hasLocalRuntime2: false,
      hasWebGpu: true,
      batteryPct: 90,
      cpuLoadPct: 30,
      privacyStrictLocalOnly: false,
    });
    expect(plan.executionTier).toBe("browser_webgpu_local");
    expect(plan.noiseSuppression).toBe("web_audio_rnnoise_wasm");
    expect(plan.captionEngine).toBe("browser_whisper_webgpu");
  });

  it("R11-03: falls back to hybrid browser + cloud summary when browser lacks WebGPU and privacyStrictLocalOnly=false", () => {
    const plan = resolveLocalAiCommsPipeline({
      clientPlatform: "browser",
      hasLocalRuntime2: false,
      hasWebGpu: false,
      batteryPct: 70,
      cpuLoadPct: 25,
      privacyStrictLocalOnly: false,
    });
    expect(plan.executionTier).toBe("hybrid_cloud_fallback");
    expect(plan.summaryEngine).toBe("cloud_api_fallback");
  });

  it("R11-04: enforces strict zero-cloud-egress when privacyStrictLocalOnly=true even without WebGPU", () => {
    const plan = resolveLocalAiCommsPipeline({
      clientPlatform: "browser",
      hasLocalRuntime2: false,
      hasWebGpu: false,
      batteryPct: 70,
      cpuLoadPct: 25,
      privacyStrictLocalOnly: true,
    });
    expect(plan.executionTier).toBe("local_cpu_minimal");
    expect(plan.summaryEngine).toBe("local_extractive_rules");
    expect(plan.cloudEgressBytes).toBe(0);
  });

  it("R11-05: auto-throttles heavy local LLM when CPU load >= 85% to protect WebRTC audio", () => {
    const plan = resolveLocalAiCommsPipeline({
      clientPlatform: "desktop",
      hasLocalRuntime2: true,
      hasWebGpu: true,
      batteryPct: 90,
      cpuLoadPct: 90,
      privacyStrictLocalOnly: false,
    });
    expect(plan.throttledForThermalOrBattery).toBe(true);
    expect(plan.summaryEngine).toBe("local_extractive_rules");
  });

  it("R11-06: auto-throttles when battery <= 15% and not plugged in", () => {
    const plan = resolveLocalAiCommsPipeline({
      clientPlatform: "desktop",
      hasLocalRuntime2: true,
      hasWebGpu: true,
      batteryPct: 12,
      cpuLoadPct: 20,
      privacyStrictLocalOnly: false,
    });
    expect(plan.throttledForThermalOrBattery).toBe(true);
  });

  it("R11-07: always enables Voice Activity Detection (VAD) to save P2P uplink bandwidth", () => {
    const plan = resolveLocalAiCommsPipeline({
      clientPlatform: "browser",
      hasLocalRuntime2: false,
      hasWebGpu: false,
      batteryPct: 50,
      cpuLoadPct: 40,
      privacyStrictLocalOnly: false,
    });
    expect(plan.vadEnabled).toBe(true);
  });

  it("R11-08: enables acoustic echo cancellation (AEC) for all voice/video modes", () => {
    const plan = resolveLocalAiCommsPipeline({
      clientPlatform: "desktop",
      hasLocalRuntime2: true,
      hasWebGpu: true,
      batteryPct: 100,
      cpuLoadPct: 10,
      privacyStrictLocalOnly: false,
    });
    expect(plan.aecEnabled).toBe(true);
  });

  it("R11-09: estimates lower latency (< 120ms) for Desktop Local Runtime than cloud fallback", () => {
    const desktop = resolveLocalAiCommsPipeline({
      clientPlatform: "desktop",
      hasLocalRuntime2: true,
      hasWebGpu: true,
      batteryPct: 80,
      cpuLoadPct: 25,
      privacyStrictLocalOnly: false,
    });
    const cloud = resolveLocalAiCommsPipeline({
      clientPlatform: "browser",
      hasLocalRuntime2: false,
      hasWebGpu: false,
      batteryPct: 80,
      cpuLoadPct: 25,
      privacyStrictLocalOnly: false,
    });
    expect(desktop.estimatedCaptionLatencyMs).toBeLessThan(120);
    expect(desktop.estimatedCaptionLatencyMs).toBeLessThan(cloud.estimatedCaptionLatencyMs);
  });

  it("R11-10: handles clamped out-of-range batteryPct and cpuLoadPct safely", () => {
    const plan = resolveLocalAiCommsPipeline({
      clientPlatform: "desktop",
      hasLocalRuntime2: true,
      hasWebGpu: true,
      batteryPct: 150,
      cpuLoadPct: -10,
      privacyStrictLocalOnly: false,
    });
    expect(plan.throttledForThermalOrBattery).toBe(false);
  });

  it("R11-11: exposes human-readable localBadgeLabel for UI status pill", () => {
    const plan = resolveLocalAiCommsPipeline({
      clientPlatform: "desktop",
      hasLocalRuntime2: true,
      hasWebGpu: true,
      batteryPct: 90,
      cpuLoadPct: 20,
      privacyStrictLocalOnly: true,
    });
    expect(plan.localBadgeLabel.length).toBeGreaterThan(0);
  });
});

describe("Round 12 (11 issues): Local Live Captions, Bilingual Translation & Action Extractor", () => {
  it("R12-01: formats live caption with speaker attribution and timestamp", () => {
    const res = processLiveCaptionSegment({
      speakerId: "u1",
      speakerName: "Alice",
      text: "We need to ship WebRTC mesh by Friday.",
      confidence: 0.94,
      language: "en",
      targetTranslateLanguage: "zh",
      timestampMs: 12_000,
    });
    expect(res.accepted).toBe(true);
    expect(res.formattedLine).toContain("Alice");
    expect(res.formattedLine).toContain("WebRTC mesh");
  });

  it("R12-02: drops low-confidence noise hallucinations (confidence < 0.45)", () => {
    const res = processLiveCaptionSegment({
      speakerId: "u1",
      speakerName: "Alice",
      text: "uh...",
      confidence: 0.25,
      language: "en",
      timestampMs: 1000,
    });
    expect(res.accepted).toBe(false);
    expect(res.dropReason).toBe("low_confidence");
  });

  it("R12-03: extracts English action items ('need to', 'will', 'action:')", () => {
    const res = processLiveCaptionSegment({
      speakerId: "u2",
      speakerName: "Bob",
      text: "Action: I will benchmark 10-peer Yjs sync tonight.",
      confidence: 0.92,
      language: "en",
      timestampMs: 2000,
    });
    expect(res.detectedActionItem).not.toBeNull();
    expect(res.detectedActionItem!.ownerName).toBe("Bob");
  });

  it("R12-04: extracts Chinese action items ('待办', '我来', '负责', '跟进')", () => {
    const res = processLiveCaptionSegment({
      speakerId: "u3",
      speakerName: "陈工",
      text: "待办：我来跟进本地 Whisper 降噪模型打包。",
      confidence: 0.91,
      language: "zh",
      timestampMs: 3000,
    });
    expect(res.detectedActionItem).not.toBeNull();
    expect(res.detectedActionItem!.ownerName).toBe("陈工");
  });

  it("R12-05: returns null detectedActionItem for casual greeting", () => {
    const res = processLiveCaptionSegment({
      speakerId: "u1",
      speakerName: "Alice",
      text: "Good morning everyone, glad to see you.",
      confidence: 0.95,
      language: "en",
      timestampMs: 4000,
    });
    expect(res.detectedActionItem).toBeNull();
  });

  it("R12-06: flags translationRequired=true when targetTranslateLanguage differs from source language", () => {
    const res = processLiveCaptionSegment({
      speakerId: "u1",
      speakerName: "Alice",
      text: "Hello team",
      confidence: 0.9,
      language: "en",
      targetTranslateLanguage: "zh",
      timestampMs: 5000,
    });
    expect(res.translationRequired).toBe(true);
  });

  it("R12-07: sets translationRequired=false when target language matches source language", () => {
    const res = processLiveCaptionSegment({
      speakerId: "u1",
      speakerName: "Alice",
      text: "你好团队",
      confidence: 0.9,
      language: "zh",
      targetTranslateLanguage: "zh",
      timestampMs: 6000,
    });
    expect(res.translationRequired).toBe(false);
  });

  it("R12-08: drops empty or whitespace-only caption segments", () => {
    const res = processLiveCaptionSegment({
      speakerId: "u1",
      speakerName: "Alice",
      text: "   ",
      confidence: 0.99,
      language: "en",
      timestampMs: 7000,
    });
    expect(res.accepted).toBe(false);
    expect(res.dropReason).toBe("empty_text");
  });

  it("R12-09: marks questionDetected=true when segment ends with '?' or '？'", () => {
    const res = processLiveCaptionSegment({
      speakerId: "u2",
      speakerName: "Bob",
      text: "10人视频通话带宽够用吗？",
      confidence: 0.93,
      language: "zh",
      timestampMs: 8000,
    });
    expect(res.questionDetected).toBe(true);
  });

  it("R12-10: trims excess whitespace from caption text", () => {
    const res = processLiveCaptionSegment({
      speakerId: "u1",
      speakerName: "Alice",
      text: "  clean   caption  ",
      confidence: 0.9,
      language: "en",
      timestampMs: 9000,
    });
    expect(res.normalizedText).toBe("clean caption");
  });

  it("R12-11: preserves confidence rounded to 2 decimals", () => {
    const res = processLiveCaptionSegment({
      speakerId: "u1",
      speakerName: "Alice",
      text: "Ready",
      confidence: 0.87654,
      language: "en",
      timestampMs: 10_000,
    });
    expect(res.confidence).toBe(0.88);
  });
});

describe("Round 13 (11 issues): Local Unread Catch-Up Summary & Smart Replies", () => {
  const unreadMsgs = [
    { authorName: "Alice", body: "我们把 WebRTC 人数上限设为 10 人直连，不需要额外 SFU 服务器。" },
    { authorName: "Bob", body: "同意！待办：我来验证 Yjs 离线重连后的消息幂等合并。" },
    { authorName: "Carol", body: "请问通知静默时段默认设为晚上 10 点到早上 8 点吗？" },
  ];

  it("R13-01: generates concise bullet summary of unread messages locally", () => {
    const res = synthesizeLocalCatchUpAndReplies(unreadMsgs, "zh");
    expect(res.bullets.length).toBeGreaterThanOrEqual(2);
    expect(res.messageCount).toBe(3);
  });

  it("R13-02: lists unique participating speakers cleanly", () => {
    const res = synthesizeLocalCatchUpAndReplies(unreadMsgs, "zh");
    expect(res.participants).toEqual(["Alice", "Bob", "Carol"]);
  });

  it("R13-03: extracts open questions from unread burst", () => {
    const res = synthesizeLocalCatchUpAndReplies(unreadMsgs, "zh");
    expect(res.openQuestions).toHaveLength(1);
    expect(res.openQuestions[0]).toContain("静默时段");
  });

  it("R13-04: extracts action items from unread burst", () => {
    const res = synthesizeLocalCatchUpAndReplies(unreadMsgs, "zh");
    expect(res.actionItems).toHaveLength(1);
    expect(res.actionItems[0]).toContain("Bob");
  });

  it("R13-05: returns exactly 3 context-aware Chinese smart reply chips for locale='zh'", () => {
    const res = synthesizeLocalCatchUpAndReplies(unreadMsgs, "zh");
    expect(res.smartReplies).toHaveLength(3);
    expect(res.smartReplies.every((r) => r.length > 0)).toBe(true);
  });

  it("R13-06: returns exactly 3 English smart reply chips for locale='en'", () => {
    const res = synthesizeLocalCatchUpAndReplies(
      [{ authorName: "Alice", body: "Can we start the 3D huddle now?" }],
      "en",
    );
    expect(res.smartReplies).toHaveLength(3);
    expect(res.smartReplies[0]).toMatch(/[A-Za-z]/);
  });

  it("R13-07: handles empty unread list gracefully with zero bullets", () => {
    const res = synthesizeLocalCatchUpAndReplies([], "zh");
    expect(res.bullets).toEqual([]);
    expect(res.messageCount).toBe(0);
    expect(res.smartReplies).toEqual([]);
  });

  it("R13-08: caps summary bullets to at most 5 even for 50 unread messages", () => {
    const many = Array.from({ length: 50 }, (_, i) => ({ authorName: `U${i % 4}`, body: `Update item ${i}` }));
    const res = synthesizeLocalCatchUpAndReplies(many, "en");
    expect(res.bullets.length).toBeLessThanOrEqual(5);
  });

  it("R13-09: redacts inline bearer tokens / API keys before emitting summary bullets", () => {
    const res = synthesizeLocalCatchUpAndReplies(
      [{ authorName: "Ops", body: "Use sk-1234567890abcdefghijklmnop for test" }],
      "en",
    );
    expect(res.bullets.join(" ")).not.toContain("sk-1234567890");
    expect(res.bullets.join(" ")).toContain("[REDACTED]");
  });

  it("R13-10: marks processedLocally=true", () => {
    const res = synthesizeLocalCatchUpAndReplies(unreadMsgs, "zh");
    expect(res.processedLocally).toBe(true);
  });

  it("R13-11: does not mutate input array", () => {
    const copy = [...unreadMsgs];
    synthesizeLocalCatchUpAndReplies(copy, "zh");
    expect(copy).toHaveLength(3);
  });
});

describe("Round 14 (11 issues): Friendly Notification Priority Router, DND & Burst Coalescing", () => {
  const defaultPrefs: FriendlyNotificationPrefs = {
    dndEnabled: false,
    quietHoursStartHour: 22,
    quietHoursEndHour: 8,
    mutedChannelIds: ["ch-noisy"],
    activeChannelId: "ch-active",
    tabFocused: true,
    allowUrgentBreakthroughDnd: true,
  };

  const mkEvent = (overrides: Partial<FriendlyNotificationEvent> = {}): FriendlyNotificationEvent => ({
    id: "n1",
    kind: "channel_broadcast",
    channelId: "ch-general",
    senderName: "Alice",
    preview: "Hello team",
    timestampMs: 100_000,
    localHour: 14,
    ...overrides,
  });

  it("R14-01: suppresses notification toast/sound when user is actively viewing the same focused channel", () => {
    const res = routeFriendlyNotification(mkEvent({ channelId: "ch-active" }), defaultPrefs, []);
    expect(res.deliverToast).toBe(false);
    expect(res.playSound).toBe(false);
    expect(res.suppressionReason).toBe("active_channel_focused");
  });

  it("R14-02: delivers toast & sound for @mention in background channel", () => {
    const res = routeFriendlyNotification(mkEvent({ kind: "direct_mention" }), defaultPrefs, []);
    expect(res.deliverToast).toBe(true);
    expect(res.playSound).toBe(true);
    expect(res.priority).toBe("high");
  });

  it("R14-03: delivers urgent ring for huddle_ring and 3d_knock", () => {
    const ring = routeFriendlyNotification(mkEvent({ kind: "huddle_ring" }), defaultPrefs, []);
    const knock = routeFriendlyNotification(mkEvent({ kind: "3d_knock" }), defaultPrefs, []);
    expect(ring.priority).toBe("urgent");
    expect(knock.priority).toBe("urgent");
  });

  it("R14-04: mutes channel_broadcast from mutedChannelIds while still incrementing badge count", () => {
    const res = routeFriendlyNotification(mkEvent({ channelId: "ch-noisy" }), defaultPrefs, []);
    expect(res.deliverToast).toBe(false);
    expect(res.incrementBadge).toBe(true);
    expect(res.suppressionReason).toBe("channel_muted");
  });

  it("R14-05: suppresses non-urgent alerts during manual DND mode", () => {
    const res = routeFriendlyNotification(
      mkEvent({ kind: "dm" }),
      { ...defaultPrefs, dndEnabled: true },
      [],
    );
    expect(res.deliverToast).toBe(false);
    expect(res.suppressionReason).toBe("dnd_active");
  });

  it("R14-06: suppresses non-urgent alerts during wraparound quiet hours (22:00 - 08:00)", () => {
    const late = routeFriendlyNotification(mkEvent({ kind: "dm", localHour: 23 }), defaultPrefs, []);
    const early = routeFriendlyNotification(mkEvent({ kind: "dm", localHour: 6 }), defaultPrefs, []);
    expect(late.deliverToast).toBe(false);
    expect(early.deliverToast).toBe(false);
    expect(late.suppressionReason).toBe("quiet_hours");
  });

  it("R14-07: allows urgent huddle_ring to break through DND when allowUrgentBreakthroughDnd=true", () => {
    const res = routeFriendlyNotification(
      mkEvent({ kind: "huddle_ring", localHour: 23 }),
      { ...defaultPrefs, dndEnabled: true, allowUrgentBreakthroughDnd: true },
      [],
    );
    expect(res.deliverToast).toBe(true);
    expect(res.playSound).toBe(true);
  });

  it("R14-08: blocks even urgent alerts when allowUrgentBreakthroughDnd=false during DND", () => {
    const res = routeFriendlyNotification(
      mkEvent({ kind: "huddle_ring" }),
      { ...defaultPrefs, dndEnabled: true, allowUrgentBreakthroughDnd: false },
      [],
    );
    expect(res.deliverToast).toBe(false);
  });

  it("R14-09: coalesces burst messages from the same channel within 30s into a single friendly digest", () => {
    const recent = [
      mkEvent({ id: "prev-1", timestampMs: 90_000 }),
      mkEvent({ id: "prev-2", timestampMs: 95_000 }),
    ];
    const res = routeFriendlyNotification(mkEvent({ id: "n3", timestampMs: 100_000 }), defaultPrefs, recent);
    expect(res.coalescedCount).toBe(3);
    expect(res.playSound).toBe(false); // Don't spam chimes on burst
    expect(res.coalescedSummary).toContain("3");
  });

  it("R14-10: does NOT coalesce messages older than 30s window", () => {
    const old = [mkEvent({ id: "old-1", timestampMs: 50_000 })];
    const res = routeFriendlyNotification(mkEvent({ id: "n2", timestampMs: 100_000 }), defaultPrefs, old);
    expect(res.coalescedCount).toBe(1);
  });

  it("R14-11: delivers alert when tabFocused=false even if activeChannelId matches", () => {
    const res = routeFriendlyNotification(
      mkEvent({ channelId: "ch-active", kind: "dm" }),
      { ...defaultPrefs, tabFocused: false },
      [],
    );
    expect(res.deliverToast).toBe(true);
  });
});

describe("Round 15 (11 issues): Multi-Org Zero-Server P2P Signaling Ticket & Rate Limiter", () => {
  const SECRET = "wsx-p2p-test-hmac-secret-2026";

  it("R15-01: issues HMAC-SHA256 signed P2P signaling ticket and verifies cleanly", () => {
    const ticket = issueP2pSignalingTicket({ orgId: "org-1", roomId: "room-a", userId: "u1", nowMs: 10_000, ttlMs: 60_000 }, SECRET);
    const check = verifyP2pSignalingTicket(ticket, { expectedOrgId: "org-1", expectedRoomId: "room-a", nowMs: 20_000 }, SECRET);
    expect(check.valid).toBe(true);
    expect(check.userId).toBe("u1");
  });

  it("R15-02: rejects cross-org signaling ticket reuse fail-closed", () => {
    const ticket = issueP2pSignalingTicket({ orgId: "org-1", roomId: "room-a", userId: "u1", nowMs: 10_000, ttlMs: 60_000 }, SECRET);
    const check = verifyP2pSignalingTicket(ticket, { expectedOrgId: "org-2", expectedRoomId: "room-a", nowMs: 20_000 }, SECRET);
    expect(check.valid).toBe(false);
    expect(check.reason).toBe("org_mismatch");
  });

  it("R15-03: rejects cross-room signaling ticket reuse fail-closed", () => {
    const ticket = issueP2pSignalingTicket({ orgId: "org-1", roomId: "room-a", userId: "u1", nowMs: 10_000, ttlMs: 60_000 }, SECRET);
    const check = verifyP2pSignalingTicket(ticket, { expectedOrgId: "org-1", expectedRoomId: "room-b", nowMs: 20_000 }, SECRET);
    expect(check.valid).toBe(false);
    expect(check.reason).toBe("room_mismatch");
  });

  it("R15-04: rejects expired signaling ticket fail-closed", () => {
    const ticket = issueP2pSignalingTicket({ orgId: "org-1", roomId: "room-a", userId: "u1", nowMs: 10_000, ttlMs: 5_000 }, SECRET);
    const check = verifyP2pSignalingTicket(ticket, { expectedOrgId: "org-1", expectedRoomId: "room-a", nowMs: 20_000 }, SECRET);
    expect(check.valid).toBe(false);
    expect(check.reason).toBe("expired");
  });

  it("R15-05: rejects tampered signature fail-closed", () => {
    const ticket = issueP2pSignalingTicket({ orgId: "org-1", roomId: "room-a", userId: "u1", nowMs: 10_000, ttlMs: 60_000 }, SECRET);
    const tampered = { ...ticket, signature: "0".repeat(ticket.signature.length) };
    const check = verifyP2pSignalingTicket(tampered, { expectedOrgId: "org-1", expectedRoomId: "room-a", nowMs: 20_000 }, SECRET);
    expect(check.valid).toBe(false);
    expect(check.reason).toBe("invalid_signature");
  });

  it("R15-06: rejects verification with wrong secret", () => {
    const ticket = issueP2pSignalingTicket({ orgId: "org-1", roomId: "room-a", userId: "u1", nowMs: 10_000, ttlMs: 60_000 }, SECRET);
    const check = verifyP2pSignalingTicket(ticket, { expectedOrgId: "org-1", expectedRoomId: "room-a", nowMs: 20_000 }, "wrong-secret");
    expect(check.valid).toBe(false);
  });

  it("R15-07: allows normal signaling traffic under 60 msgs / 10s window", () => {
    const timestamps = Array.from({ length: 10 }, (_, i) => 10_000 + i * 500);
    const res = evaluateSignalingRateLimit(timestamps, 15_000);
    expect(res.allowed).toBe(true);
    expect(res.remaining).toBe(50);
  });

  it("R15-08: blocks signaling flood exceeding 60 msgs / 10s window and computes retryAfterMs", () => {
    const timestamps = Array.from({ length: 60 }, (_, i) => 10_000 + i * 100);
    const res = evaluateSignalingRateLimit(timestamps, 16_000);
    expect(res.allowed).toBe(false);
    expect(res.retryAfterMs).toBeGreaterThan(0);
  });

  it("R15-09: evicts expired timestamps older than 10s window automatically", () => {
    const timestamps = Array.from({ length: 60 }, (_, i) => 1_000 + i * 50);
    const res = evaluateSignalingRateLimit(timestamps, 20_000);
    expect(res.allowed).toBe(true);
    expect(res.remaining).toBe(60);
  });

  it("R15-10: rejects empty secret fail-closed on verify", () => {
    const ticket = issueP2pSignalingTicket({ orgId: "org-1", roomId: "room-a", userId: "u1", nowMs: 10_000, ttlMs: 60_000 }, SECRET);
    const check = verifyP2pSignalingTicket(ticket, { expectedOrgId: "org-1", expectedRoomId: "room-a", nowMs: 20_000 }, "");
    expect(check.valid).toBe(false);
  });

  it("R15-11: clamps ticket TTL to maximum 15 minutes (900_000ms) for security hygiene", () => {
    const ticket = issueP2pSignalingTicket({ orgId: "org-1", roomId: "room-a", userId: "u1", nowMs: 10_000, ttlMs: 99_999_999 }, SECRET);
    expect(ticket.expiresAtMs - ticket.issuedAtMs).toBe(900_000);
  });
});
