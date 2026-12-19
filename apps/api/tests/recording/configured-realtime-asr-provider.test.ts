/**
 * #802 hotfix -- `ConfiguredRealtimeAsrProvider`'s wire protocol against a REAL dashscope
 * shape, not the loopback's own (previously wrong) assumptions.
 *
 * Before this file existed, the only coverage of this provider's actual upstream protocol
 * was `loopback-asr-provider.ts` (used by the fullstack e2e smoke) -- and that loopback was
 * written by the SAME person with the SAME wrong assumptions as the adapter it stood in
 * for, so the smoke test stayed green while the real `wss://dashscope.aliyuncs.com/…`
 * endpoint rejected the exact frames being sent (verified directly against the real
 * endpoint on devapp with the real `KERNEL_ASR_API_KEY`, see issue #802's own body -- no
 * key or its value appears in this repo). This file's fake upstream mirrors the REAL
 * protocol shape (query-param model selection, `session.update`, `input_audio_format:
 * "pcm"`, top-level `sample_rate`) so a regression back to the wrong shape fails a test
 * that runs on every push, not just a manual devapp probe.
 */
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WebSocket, WebSocketServer, type WebSocket as WsWebSocket } from "ws";
import { DEPLOYMENT_EDITION_ENV } from "@repo/contracts/deployment";
import { ConfiguredRealtimeAsrProvider, realtimeAudioBacklogExceeded, resolveRecordingTurnSilenceMs, upstreamAudioFlowState } from "../../src/infrastructure/recording/configured-realtime-asr-provider";
import { PgAsrRequestAccounting } from "../../src/infrastructure/auth/pg-asr-request-accounting";
import { toOrgId } from "../../src/domain/org-id";
import type { IdentityRepository } from "../../src/application/identity/ports";
import type { DatabasePort, TenantSession } from "../../src/application/ports/database.port";
import type { AsrAudioFormat, AsrSessionHandlers } from "../../src/application/recording/asr-ports";
import type { RecordingUnitOfWork } from "../../src/application/recording/session-lifecycle-ports";

const AUDIO: AsrAudioFormat = { sampleRate: 16_000, channels: 1, encoding: "pcm16le" };
const MODEL = "qwen3-asr-flash-realtime";

/** Records handler calls so assertions can inspect them without racing promises. */
function recordingHandlers(): AsrSessionHandlers & {
  readonly partials: string[];
  readonly finals: string[];
  readonly errors: { reason: string; detail: string }[];
  readonly closedCount: { value: number };
} {
  const partials: string[] = [];
  const finals: string[] = [];
  const errors: { reason: string; detail: string }[] = [];
  const closedCount = { value: 0 };
  return {
    partials, finals, errors, closedCount,
    onPartial: (t) => partials.push(t.text),
    onFinal: (t) => finals.push(t.text),
    onError: (reason, detail) => errors.push({ reason, detail }),
    onClosed: () => { closedCount.value += 1; },
  };
}

interface FakeUpstream {
  readonly port: number;
  readonly seenUrl: { value: string };
  readonly seenFrames: { type?: string; session?: unknown }[];
  close: () => Promise<void>;
}

/** Behaviour is parameterized so each test can drive a different real-protocol scenario. */
async function startFakeUpstream(
  onFrame: (frame: { type?: string; session?: unknown }, ws: WsWebSocket) => void,
): Promise<FakeUpstream> {
  const server: Server = createServer();
  const wss = new WebSocketServer({ server });
  const seenUrl = { value: "" };
  const seenFrames: { type?: string; session?: unknown }[] = [];
  wss.on("connection", (ws, req) => {
    seenUrl.value = req.url ?? "";
    ws.on("message", (raw: Buffer) => {
      const frame = JSON.parse(String(raw)) as { type?: string; session?: unknown };
      seenFrames.push(frame);
      onFrame(frame, ws);
    });
  });
  const port = await new Promise<number>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve((server.address() as AddressInfo).port));
  });
  return {
    port, seenUrl, seenFrames,
    close: () => new Promise<void>((resolve) => { wss.close(); server.close(() => resolve()); }),
  };
}

let upstream: FakeUpstream | null = null;

afterEach(async () => {
  vi.unstubAllEnvs();
  if (upstream) await upstream.close();
  upstream = null;
});

describe("ConfiguredRealtimeAsrProvider -- real dashscope realtime protocol shape", () => {
  it("transcribes on the bundled desktop gateway with a broken credit spool and still checks membership", async () => {
    vi.stubEnv(DEPLOYMENT_EDITION_ENV, "local");
    vi.stubEnv("WORKSPACEX_CREDIT_RECEIPT_DIR", fileURLToPath(import.meta.url));
    upstream = await startFakeUpstream((frame, ws) => {
      if (frame.type === "input_audio_buffer.append") ws.send(JSON.stringify({
        type: "conversation.item.input_audio_transcription.completed", transcript: "本机录音已转写",
      }));
      if (frame.type === "session.finish") ws.send(JSON.stringify({ type: "session.finished" }));
    });

    const orgId = toOrgId("desktop-local-org");
    const query = vi.fn();
    const db: DatabasePort = {
      withTenant: async (_orgId, work) => work({ query } as unknown as TenantSession),
      withoutTenant: async () => { throw new Error("Missing tenant scope"); },
      close: async () => {},
    };
    const findOrgMembership = vi.fn(async (userId: string) => userId === "local-owner" ? { userId, orgId } : null);
    const accounting = new PgAsrRequestAccounting(db, () => ({
      identities: { findOrgMembership } as unknown as IdentityRepository,
      recording: {} as RecordingUnitOfWork,
    }));
    const provider = new ConfiguredRealtimeAsrProvider({
      provider: "local-gateway", baseUrl: `ws://127.0.0.1:${upstream.port}`, apiKey: "local", model: MODEL,
    }, accounting);
    const handlers = recordingHandlers();

    await expect(provider.open(handlers, AUDIO, {
      accountingContext: { kind: "draft", orgId, userId: "not-a-member" },
    })).rejects.toThrow("ASR_ACCOUNTING_OWNER_DENIED");
    expect(upstream.seenUrl.value).toBe("");

    const session = await provider.open(handlers, AUDIO, {
      accountingContext: { kind: "draft", orgId, userId: "local-owner" },
    });
    try {
      session.pushAudio(new Uint8Array(3200));
      await expect.poll(() => handlers.finals).toEqual(["本机录音已转写"]);
      await session.finish();
      expect(query).not.toHaveBeenCalled();
      expect(findOrgMembership.mock.calls).toEqual([["not-a-member", orgId], ["local-owner", orgId]]);
    } finally { session.abort(); }
  });

  it.each([
    ["cloud", "local-gateway", "ws://127.0.0.1:3320"],
    ["local", "local-gateway", "wss://asr.example.invalid"],
    ["local", "dashscope", "ws://127.0.0.1:3320"],
  ])("keeps cloud admission for edition %s, provider %s, endpoint %s", async (edition, provider, baseUrl) => {
    vi.stubEnv(DEPLOYMENT_EDITION_ENV, edition);
    const start = vi.fn(async () => { throw new Error("cloud-credit-admission"); });
    const instance = new ConfiguredRealtimeAsrProvider({ provider, baseUrl, apiKey: "test", model: MODEL }, { start });
    await expect(instance.open(recordingHandlers(), AUDIO, {
      accountingContext: { kind: "draft", orgId: toOrgId("org-test"), userId: "user-test" },
    })).rejects.toThrow("cloud-credit-admission");
    expect(start).toHaveBeenCalledWith(expect.anything(), expect.not.objectContaining({ onDevice: true }));
  });

  it("finishes default draft VAD without committing, retaining the tail until session.finished", async () => {
    upstream = await startFakeUpstream((frame, ws) => {
      if (frame.type === "session.update") ws.send(JSON.stringify({
        type: "conversation.item.input_audio_transcription.completed", transcript: "first sentence",
      }));
      if (frame.type === "input_audio_buffer.commit") {
        ws.send(JSON.stringify({ type: "error", error: { message: "commit disabled in VAD mode" } }));
        ws.close();
      }
      if (frame.type === "session.finish") {
        ws.send(JSON.stringify({ type: "conversation.item.input_audio_transcription.completed", transcript: "tail one" }));
        setTimeout(() => {
          ws.send(JSON.stringify({ type: "conversation.item.input_audio_transcription.completed", transcript: "tail two" }));
          ws.send(JSON.stringify({ type: "session.finished" }));
        }, 25);
      }
    });
    const handlers = recordingHandlers();
    const session = await new ConfiguredRealtimeAsrProvider({
      provider: "dashscope", baseUrl: `ws://127.0.0.1:${upstream.port}`, apiKey: "k", model: MODEL,
    }).open(handlers, AUDIO);
    try {
      await expect.poll(() => handlers.finals.length).toBe(1);
      session.pushAudio(new Uint8Array(3200));
      await session.finish();
      expect(handlers.errors).toEqual([]);
      expect(handlers.finals).toEqual(["first sentence", "tail one", "tail two"]);
      expect(upstream.seenFrames.filter(f => f.type === "session.finish")).toHaveLength(1);
      expect(upstream.seenFrames.some(f => f.type === "input_audio_buffer.commit")).toBe(false);
    } finally { session.abort(); }
  });

  it("caps encoded upstream audio at approximately one second", () => {
    expect(realtimeAudioBacklogExceeded(45_000, 2_000)).toBe(false);
    expect(realtimeAudioBacklogExceeded(47_000, 2_000)).toBe(true);
  });

  it("allows draft dictation to ride through short backlog without relaxing the recording cap", () => {
    expect(realtimeAudioBacklogExceeded(47_000, 2_000, true)).toBe(false);
    expect(realtimeAudioBacklogExceeded(142_000, 2_000, true)).toBe(false);
    expect(realtimeAudioBacklogExceeded(143_000, 2_000, true)).toBe(true);
  });

  it("keeps one draft socket through a short upstream backlog", async () => {
    upstream = await startFakeUpstream((frame, ws) => {
      if (frame.type === "input_audio_buffer.append") ws.send(JSON.stringify({
        type: "conversation.item.input_audio_transcription.text", text: "still listening",
      }));
      if (frame.type === "session.finish") ws.send(JSON.stringify({ type: "session.finished" }));
    });
    const handlers = recordingHandlers();
    const session = await new ConfiguredRealtimeAsrProvider({
      provider: "dashscope", baseUrl: `ws://127.0.0.1:${upstream.port}`, apiKey: "k", model: MODEL,
    }).open(handlers, AUDIO, { accountingContext: { kind: "draft", orgId: toOrgId("org-test"), userId: "user-test" } });
    const buffered = vi.spyOn(WebSocket.prototype, "bufferedAmount", "get").mockReturnValue(60_000);
    try {
      session.pushAudio(new Uint8Array(3_200));
      await expect.poll(() => handlers.partials.length).toBe(1);
      buffered.mockReturnValue(0);
      session.pushAudio(new Uint8Array(3_200));
      await expect.poll(() => handlers.partials.length).toBe(2);
      expect(handlers.closedCount.value).toBe(0);
      expect(handlers.errors).toEqual([]);
      await session.finish();
      expect(upstream.seenFrames.map(frame => frame.type)).toEqual([
        "session.update", "input_audio_buffer.append", "input_audio_buffer.append", "session.finish",
      ]);
    } finally {
      buffered.mockRestore();
      session.abort();
    }
  });

  it("enters slow at 400ms of upstream backlog and recovers below 200ms", () => {
    expect(upstreamAudioFlowState("normal", 19_200)).toEqual({ state: "slow", queuedMs: 400 });
    expect(upstreamAudioFlowState("slow", 9_600)).toEqual({ state: "normal", queuedMs: 200 });
    expect(upstreamAudioFlowState("slow", 12_000)).toEqual({ state: "slow", queuedMs: 250 });
  });

  it.each([undefined, "", "abc", "0", "199", "2001", "600.5", Infinity])("bounds invalid recording endpointing override %s", raw => {
    expect(resolveRecordingTurnSilenceMs(raw)).toBe(900);
  });
  it.each([200, 400, 800, 1200, 2000])("accepts recording endpointing override %s", value => {
    expect(resolveRecordingTurnSilenceMs(String(value))).toBe(value);
  });

  it("passes the model as a `?model=` query param on the connection URL, not only via a post-connect message", async () => {
    upstream = await startFakeUpstream(() => {});
    const provider = new ConfiguredRealtimeAsrProvider({
      provider: "dashscope", baseUrl: `ws://127.0.0.1:${upstream.port}`, apiKey: "k", model: MODEL,
    });
    const handlers = recordingHandlers();
    const session = await provider.open(handlers, AUDIO);
    await new Promise((r) => setTimeout(r, 20));
    expect(upstream.seenUrl.value).toBe(`/?model=${MODEL}`);
    session.abort();
  });

  it("sends `session.update` (not `transcription_session.update`) with `input_audio_format: \"pcm\"` and a top-level `sample_rate`", async () => {
    upstream = await startFakeUpstream(() => {});
    const provider = new ConfiguredRealtimeAsrProvider({
      provider: "dashscope", baseUrl: `ws://127.0.0.1:${upstream.port}`, apiKey: "k", model: MODEL,
    });
    const handlers = recordingHandlers();
    const session = await provider.open(handlers, AUDIO);
    await new Promise((r) => setTimeout(r, 20));
    const update = upstream.seenFrames.find((f) => f.type === "session.update");
    expect(update).toBeDefined();
    expect(update?.session).toMatchObject({ input_audio_format: "pcm", sample_rate: AUDIO.sampleRate });
    // The wrong field names/values this hotfix removed must never reappear.
    expect(JSON.stringify(update?.session)).not.toContain("input_audio_sample_rate");
    expect(JSON.stringify(update?.session)).not.toContain("pcm16le");
    session.abort();
  });

  // PROP-CHAT-ASR-LATENCY-001 —— 未配置静音阈值时也使用经 devapp 验证的 400ms 默认值，
  // 避免部署漏配后退回上游更慢的默认断句行为。
  it("defaults `turn_detection.silence_duration_ms` to 400 when unset", async () => {
    upstream = await startFakeUpstream(() => {});
    const provider = new ConfiguredRealtimeAsrProvider({
      provider: "dashscope", baseUrl: `ws://127.0.0.1:${upstream.port}`, apiKey: "k", model: MODEL,
    });
    const session = await provider.open(recordingHandlers(), AUDIO);
    await new Promise((r) => setTimeout(r, 20));
    const update = upstream.seenFrames.find((f) => f.type === "session.update");
    expect(update?.session).toMatchObject({
      turn_detection: { type: "server_vad", silence_duration_ms: 400 },
    });
    session.abort();
  });

  it("sends `turn_detection.silence_duration_ms` only when turnDetectionSilenceMs is explicitly set", async () => {
    upstream = await startFakeUpstream(() => {});
    const provider = new ConfiguredRealtimeAsrProvider({
      provider: "dashscope", baseUrl: `ws://127.0.0.1:${upstream.port}`, apiKey: "k", model: MODEL,
      turnDetectionSilenceMs: 300,
    });
    const session = await provider.open(recordingHandlers(), AUDIO);
    await new Promise((r) => setTimeout(r, 20));
    const update = upstream.seenFrames.find((f) => f.type === "session.update");
    expect(update?.session).toMatchObject({
      turn_detection: { type: "server_vad", silence_duration_ms: 300 },
    });
    session.abort();
  });

  it.each([undefined, 650, 1200])("uses an isolated recording silence window (%s) without buffering interim text or rewriting finals", async (override) => {
    const text = "今天 3.14 元，明天呢？可以！";
    upstream = await startFakeUpstream((frame, ws) => {
      if (frame.type === "session.update") ws.send(JSON.stringify({ type: "session.updated" }));
      if (frame.type === "input_audio_buffer.append") ws.send(JSON.stringify({
        type: "conversation.item.input_audio_transcription.text", text: "今天 3.14", stash: " 元",
      }));
      if (frame.type === "input_audio_buffer.commit") ws.send(JSON.stringify({ type: "error", error: { message: "commit disabled in VAD mode" } }));
      if (frame.type === "session.finish") {
        ws.send(JSON.stringify({ type: "conversation.item.input_audio_transcription.completed", transcript: text }));
        ws.send(JSON.stringify({ type: "session.finished" }));
      }
    });
    const provider = new ConfiguredRealtimeAsrProvider({ provider: "dashscope", baseUrl: `ws://127.0.0.1:${upstream.port}`,
      apiKey: "k", model: MODEL, turnDetectionSilenceMs: 300, recordingTurnDetectionSilenceMs: override });
    const handlers = recordingHandlers();
    const session = await provider.open(handlers, AUDIO, { turnDetection: "recording" });
    try {
      await expect.poll(() => upstream?.seenFrames.find(f => f.type === "session.update")?.session).toMatchObject({
        turn_detection: { type: "server_vad", silence_duration_ms: override ?? 900 },
      });
      session.pushAudio(new Uint8Array(3200));
      // No final exists yet: partial delivery cannot wait for sentence completion.
      await expect.poll(() => handlers.partials).toEqual(["今天 3.14 元"]);
      expect(handlers.finals).toEqual([]);
      await session.finish();
      expect(handlers.finals).toEqual([text]);
      expect(handlers.errors).toEqual([]);
      expect(upstream.seenFrames.some(f => f.type === "input_audio_buffer.commit")).toBe(false);
    } finally { session.abort(); }
  });

  it("pairs recording VAD boundaries by item, consumes each pair once and rejects invalid clocks", async () => {
    upstream = await startFakeUpstream((frame, ws) => {
      if (frame.type !== "session.finish") return;
      const send = (type: string, item_id: string, data: object) => ws.send(JSON.stringify({ type, item_id, ...data }));
      for (const [id, start, end] of [["a", 0, 40], ["b", 45, 75], ["c", 85, 80], ["d", "0", 100]] as const) {
        send("input_audio_buffer.speech_started", id, { audio_start_ms: start });
        send("input_audio_buffer.speech_stopped", id, { audio_end_ms: end });
      }
      for (const id of ["a", "b", "b", "c", "d"]) {
        send("conversation.item.input_audio_transcription.completed", id, { transcript: "重复" });
      }
      // Missing finals must not accumulate unbounded timing metadata.
      for (let n = 0; n < 9; n++) {
        send("input_audio_buffer.speech_started", String(n), { audio_start_ms: 80 + n });
        send("input_audio_buffer.speech_stopped", String(n), { audio_end_ms: 81 + n });
      }
      for (const id of ["0", "8"]) {
        send("conversation.item.input_audio_transcription.completed", id, { transcript: "积压" });
      }
      ws.send(JSON.stringify({ type: "session.finished" }));
    });
    const ranges: unknown[] = [];
    const provider = new ConfiguredRealtimeAsrProvider({ provider: "dashscope",
      baseUrl: `ws://127.0.0.1:${upstream.port}`, apiKey: "k", model: MODEL });
    const session = await provider.open({ ...recordingHandlers(), onFinal: t => ranges.push(t.speechRange) },
      AUDIO, { turnDetection: "recording" });
    try {
      session.pushAudio(new Uint8Array(3200));
      await session.finish();
      expect(ranges).toEqual([
        { startMs: 0, endMs: 40 }, { startMs: 45, endMs: 75 },
        undefined, undefined, undefined, undefined, { startMs: 88, endMs: 89 },
      ]);
    } finally { session.abort(); }
  });

  it.each([true, false])("requires recording session.finished even with prior finals (ack=%s)", async (ack) => {
    upstream = await startFakeUpstream((frame, ws) => {
      if (frame.type === "session.update") {
        ws.send(JSON.stringify({ type: "conversation.item.input_audio_transcription.completed", transcript: "已保存。" }));
      }
      if (frame.type === "session.finish" && ack) ws.send(JSON.stringify({ type: "session.finished" }));
    });
    const handlers = recordingHandlers();
    const session = await new ConfiguredRealtimeAsrProvider({ provider: "dashscope", baseUrl: `ws://127.0.0.1:${upstream.port}`,
      apiKey: "k", model: MODEL }).open(handlers, AUDIO, { turnDetection: "recording" });
    await expect.poll(() => handlers.finals.length).toBe(1);
    const setTimer = globalThis.setTimeout;
    const timer = vi.spyOn(globalThis, "setTimeout").mockImplementation((callback, delay, ...args) =>
      setTimer(callback, delay === 15_000 ? 25 : delay, ...args));
    try {
      await session.finish();
      expect(handlers.errors.length).toBe(ack ? 0 : 1);
      expect(upstream.seenFrames.some(f => f.type === "session.finish")).toBe(true);
      expect(upstream.seenFrames.some(f => f.type === "input_audio_buffer.commit")).toBe(false);
    } finally { timer.mockRestore(); session.abort(); }
  });

  it("stops a silent recording with the explicit no-speech session.finished receipt", async () => {
    upstream = await startFakeUpstream((frame, ws) => {
      if (frame.type === "session.finish") ws.send(JSON.stringify({ type: "session.finished" }));
    });
    const handlers = recordingHandlers();
    const session = await new ConfiguredRealtimeAsrProvider({ provider: "dashscope", baseUrl: `ws://127.0.0.1:${upstream.port}`,
      apiKey: "k", model: MODEL }).open(handlers, AUDIO, { turnDetection: "recording" });
    try {
      await session.finish();
      expect(handlers.errors).toEqual([]);
      expect(handlers.finals).toEqual([]);
    } finally { session.abort(); }
  });

  it.each(["650", "oops", "9000"])("isolates recording env %s from chat and manual sessions on the same provider", async (value) => {
    upstream = await startFakeUpstream(() => {});
    vi.stubEnv("KERNEL_ASR_PROVIDER", "dashscope");
    vi.stubEnv("KERNEL_ASR_BASE_URL", `ws://127.0.0.1:${upstream.port}`);
    vi.stubEnv("KERNEL_ASR_API_KEY", "synthetic-test-key");
    vi.stubEnv("KERNEL_ASR_MODEL", MODEL);
    vi.stubEnv("KERNEL_ASR_TURN_SILENCE_MS", "350");
    vi.stubEnv("KERNEL_ASR_RECORDING_TURN_SILENCE_MS", value);
    const provider = new ConfiguredRealtimeAsrProvider();
    const sessions = [];
    try {
      sessions.push(await provider.open(recordingHandlers(), AUDIO, { turnDetection: "recording" }));
      sessions.push(await provider.open(recordingHandlers(), AUDIO));
      sessions.push(await provider.open(recordingHandlers(), AUDIO, { turnDetection: "manual" }));
      await expect.poll(() => upstream?.seenFrames.filter(f => f.type === "session.update").length).toBe(3);
      expect(upstream.seenFrames.filter(f => f.type === "session.update").map(f => f.session)).toEqual([
        expect.objectContaining({ turn_detection: { type: "server_vad", silence_duration_ms: value === "650" ? 650 : 900 } }),
        expect.objectContaining({ turn_detection: { type: "server_vad", silence_duration_ms: 350 } }),
        expect.objectContaining({ turn_detection: null }),
      ]);
    } finally { sessions.forEach(session => session.abort()); }
  });

  it("forwards the official text plus stash interim event before the final transcript", async () => {
    upstream = await startFakeUpstream((frame, ws) => {
      if (frame.type === "session.update") ws.send(JSON.stringify({ type: "session.updated" }));
      if (frame.type === "input_audio_buffer.commit") {
        ws.send(JSON.stringify({
          type: "conversation.item.input_audio_transcription.text",
          text: "你",
          stash: "好",
        }));
        ws.send(JSON.stringify({
          type: "conversation.item.input_audio_transcription.completed", transcript: "你好", confidence: 0.9,
        }));
      }
    });
    const provider = new ConfiguredRealtimeAsrProvider({
      provider: "dashscope", baseUrl: `ws://127.0.0.1:${upstream.port}`, apiKey: "k", model: MODEL,
    });
    const handlers = recordingHandlers();
    const session = await provider.open(handlers, AUDIO);
    session.commit();
    await new Promise((r) => setTimeout(r, 30));
    expect(handlers.partials).toEqual(["你好"]);
    expect(handlers.finals).toEqual(["你好"]);
    session.abort();
  });

  it("#802 -- an unexpected upstream close (never caller-initiated via finish()/abort()) is reported as a real error, not silently treated as a clean finish", async () => {
    upstream = await startFakeUpstream((frame, ws) => {
      // Simulate exactly what the real bug looked like: upstream accepts the connection,
      // then rejects it almost immediately (e.g. a rejected default model) WITHOUT ever
      // sending an `error` frame first -- a raw close, same as the real dashscope 1007.
      if (frame.type === "session.update") ws.close(1007, "Model not found");
    });
    const provider = new ConfiguredRealtimeAsrProvider({
      provider: "dashscope", baseUrl: `ws://127.0.0.1:${upstream.port}`, apiKey: "k", model: MODEL,
    });
    const handlers = recordingHandlers();
    await provider.open(handlers, AUDIO);
    await new Promise((r) => setTimeout(r, 30));
    // This is the exact assertion that would have caught #802 before it ever reached
    // production: a run that transcribed nothing must not look identical to a clean finish.
    expect(handlers.errors).toHaveLength(1);
    expect(handlers.errors[0]?.reason).toBe("ASR_PROVIDER_UNAVAILABLE");
    expect(handlers.errors[0]?.detail).toContain("unexpectedly");
    expect(handlers.closedCount.value).toBe(1);
  });

  it.each([true, false])("missing session.finished is an error even with prior final=%s", async priorFinal => {
    let finalDelivered!: () => void;
    const finalReady = new Promise<void>(resolve => { finalDelivered = resolve; });
    upstream = await startFakeUpstream((frame, ws) => {
      if (frame.type === "session.update") {
        ws.send(JSON.stringify({ type: "session.updated" }));
        if (priorFinal) ws.send(JSON.stringify({
          type: "conversation.item.input_audio_transcription.completed", transcript: "already persisted",
        }));
      }
      // Prior confirmed text cannot stand in for the session completion receipt.
    });
    const handlers = recordingHandlers();
    const provider = new ConfiguredRealtimeAsrProvider({
      provider: "dashscope", baseUrl: `ws://127.0.0.1:${upstream.port}`, apiKey: "k", model: MODEL,
    });
    const session = await provider.open({ ...handlers,
      onFinal: final => { handlers.onFinal(final); finalDelivered(); },
    }, AUDIO);
    if (priorFinal) await finalReady;
    // Advance only the grace timer; websocket IO continues on real timers.
    const setTimer = globalThis.setTimeout;
    const timer = vi.spyOn(globalThis, "setTimeout").mockImplementation((callback, delay, ...args) =>
      setTimer(callback, delay === 15_000 ? 25 : delay, ...args));
    try {
      await session.finish();
      expect(handlers.finals).toEqual(priorFinal ? ["already persisted"] : []);
      expect(handlers.errors).toEqual([{
        reason: "ASR_PROVIDER_UNAVAILABLE", detail: "upstream did not settle the final segment in time",
      }]);
      expect(upstream.seenFrames.filter(frame => frame.type === "session.finish")).toHaveLength(1);
      expect(upstream.seenFrames.some(frame => frame.type === "input_audio_buffer.commit")).toBe(false);
    } finally { timer.mockRestore(); session.abort(); }
  });

  it("a caller-initiated finish() waits for the successful terminal receipt before closing", async () => {
    upstream = await startFakeUpstream((frame, ws) => {
      if (frame.type === "session.finish") {
        ws.send(JSON.stringify({ type: "conversation.item.input_audio_transcription.completed", transcript: "ok" }));
        ws.send(JSON.stringify({ type: "session.finished" }));
      }
    });
    const handlers = recordingHandlers();
    const session = await new ConfiguredRealtimeAsrProvider({
      provider: "dashscope", baseUrl: `ws://127.0.0.1:${upstream.port}`, apiKey: "k", model: MODEL,
    }).open(handlers, AUDIO);
    try {
      await session.finish();
      expect(handlers.errors).toEqual([]);
      expect(handlers.finals).toEqual(["ok"]);
    } finally { session.abort(); }
  });

  it.each([0, 32000])("default VAD accepts an explicit no-speech completion without fabricating text (%s bytes)", async bytes => {
    upstream = await startFakeUpstream((frame, ws) => {
      if (frame.type === "input_audio_buffer.commit") {
        ws.send(JSON.stringify({ type: "error", error: { message: "commit disabled in VAD mode" } }));
        ws.close();
      }
      if (frame.type === "session.finish") ws.send(JSON.stringify({ type: "session.finished" }));
    });
    const handlers = recordingHandlers();
    const session = await new ConfiguredRealtimeAsrProvider({
      provider: "dashscope", baseUrl: `ws://127.0.0.1:${upstream.port}`, apiKey: "k", model: MODEL,
    }).open(handlers, AUDIO);
    try {
      if (bytes) session.pushAudio(new Uint8Array(bytes));
      await session.finish();
      expect(handlers.finals).toEqual([]);
      expect(handlers.errors).toEqual([]);
      expect(upstream.seenFrames.some(frame => frame.type === "input_audio_buffer.commit")).toBe(false);
    } finally { session.abort(); }
  });

  it.each(["error", "close"])("preserves a real stop %s even after a prior final", async kind => {
    upstream = await startFakeUpstream((frame, ws) => {
      if (frame.type === "session.update") ws.send(JSON.stringify({
        type: "conversation.item.input_audio_transcription.completed", transcript: "already confirmed",
      }));
      if (frame.type === "session.finish") {
        if (kind === "error") ws.send(JSON.stringify({ type: "error", error: { message: "buffer too small" } }));
        ws.close();
      }
    });
    const handlers = recordingHandlers();
    const session = await new ConfiguredRealtimeAsrProvider({
      provider: "dashscope", baseUrl: `ws://127.0.0.1:${upstream.port}`, apiKey: "k", model: MODEL,
    }).open(handlers, AUDIO);
    try {
      await expect.poll(() => handlers.finals.length).toBe(1);
      await session.finish();
      expect(handlers.finals).toEqual(["already confirmed"]);
      expect(handlers.errors).toHaveLength(1);
      expect(handlers.errors[0]?.reason).toBe("ASR_PROVIDER_UNAVAILABLE");
    } finally { session.abort(); }
  });

  it("issue #2637 ③ -- the same 'buffer too small' error OUTSIDE of finish() (not caller-initiated) still reports as a real error", async () => {
    upstream = await startFakeUpstream((frame, ws) => {
      if (frame.type === "session.update") {
        ws.send(JSON.stringify({
          type: "error",
          error: { message: "Error committing input audio buffer: buffer too small. Expected at least 100ms of audio, but buffer only has 0.00ms of audio." },
        }));
        // 与既有的「an explicit `error` frame…」用例同一套写法：真实上游发完 `error`
        // 帧几乎总是紧跟着关闭连接，这里也让 fake upstream 主动关闭——否则连接会一直
        // 开着，`afterEach` 里 `wss.close()` 得等所有连接自然断开才回调，白白拖慢
        // 这条用例（且与本文件其它用例的既有写法不一致）。
        ws.close();
      }
    });
    const provider = new ConfiguredRealtimeAsrProvider({
      provider: "dashscope", baseUrl: `ws://127.0.0.1:${upstream.port}`, apiKey: "k", model: MODEL,
    });
    const handlers = recordingHandlers();
    await provider.open(handlers, AUDIO);
    await new Promise((r) => setTimeout(r, 30));
    expect(handlers.errors).toHaveLength(1);
    expect(handlers.errors[0]?.reason).toBe("ASR_PROVIDER_UNAVAILABLE");
  });

  it("an explicit `error` frame from upstream is reported once, not duplicated by the close that follows it", async () => {
    upstream = await startFakeUpstream((frame, ws) => {
      if (frame.type === "session.update") {
        ws.send(JSON.stringify({ type: "error", error: { message: "Audio format is not valid 'pcm16'!" } }));
        ws.close();
      }
    });
    const provider = new ConfiguredRealtimeAsrProvider({
      provider: "dashscope", baseUrl: `ws://127.0.0.1:${upstream.port}`, apiKey: "k", model: MODEL,
    });
    const handlers = recordingHandlers();
    await provider.open(handlers, AUDIO);
    await new Promise((r) => setTimeout(r, 30));
    expect(handlers.errors).toHaveLength(1);
    expect(handlers.errors[0]?.reason).toBe("AUDIO_FORMAT_REJECTED");
  });
});
