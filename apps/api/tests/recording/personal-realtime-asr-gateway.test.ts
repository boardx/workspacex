import { createServer, type Server } from "node:http";
import { once } from "node:events";
import { afterEach, describe, expect, it } from "vitest";
import { WebSocket, WebSocketServer } from "ws";
import type { AsrProviderPort, AsrSessionHandlers } from "../../src/application/recording/asr-ports";
import type { PersonalTranscriptionRepository } from "../../src/application/recording/personal-transcription-ports";
import type { AsrUsageEvent, AsrUsageMeter, RealtimeAsrTicketStore } from "../../src/application/recording/personal-realtime-asr";
import type { IdGenerator } from "../../src/application/recording/ports";
import { attachPersonalRealtimeAsrGateway, type PersonalRealtimeAsrGatewayDeps } from "../../src/interface/ws/personal-realtime-asr.gateway";
import { ConfiguredRealtimeAsrProvider } from "../../src/infrastructure/recording/configured-realtime-asr-provider";
import { toOrgId } from "../../src/domain/org-id";

const ORG = toOrgId("org-personal-asr-gateway");
const TRANSCRIPTION = "transcription-1";
const CAPTURE = "capture-1";
const OWNER = "user-1";
const servers: Server[] = [];
const clients: WebSocket[] = [];
const gateways: WebSocketServer[] = [];

afterEach(async () => {
  for (const client of clients.splice(0)) client.terminate();
  await Promise.all(gateways.splice(0).map(gateway => {
    for (const socket of gateway.clients) socket.terminate();
    return new Promise<void>(resolve => gateway.close(() => resolve()));
  }));
  await Promise.all(servers.splice(0).map(server => new Promise<void>(resolve => server.close(() => resolve()))));
});

describe("personal realtime ASR gateway", () => {
  it.each([
    { issue: "mismatched item", id: "other", start: 1_150, end: 1_400 },
    { issue: "overlapping range", id: "second", start: 900, end: 1_400 },
    { issue: "future range", id: "second", start: 1_150, end: 1_501 },
    { issue: "missing stop", id: "second", start: 1_150, end: null },
  ])("uses matched VAD times, falls back on $issue and bills the full PCM", async ({ id, start, end }) => {
    const server = createServer(); servers.push(server);
    const upstream = new WebSocketServer({ server }); gateways.push(upstream);
    upstream.on("connection", socket => socket.on("message", raw => {
      if (JSON.parse(String(raw)).type !== "session.finish") return;
      const send = (frame: object) => socket.send(JSON.stringify(frame));
      send({ type: "input_audio_buffer.speech_started", item_id: "first", audio_start_ms: 120 });
      send({ type: "input_audio_buffer.speech_stopped", item_id: "first", audio_end_ms: 1_100 });
      send({ type: "input_audio_buffer.speech_started", item_id: id, audio_start_ms: start });
      if (end !== null) send({ type: "input_audio_buffer.speech_stopped", item_id: id, audio_end_ms: end });
      send({ type: "conversation.item.input_audio_transcription.completed", item_id: "first", transcript: "第一句。" });
      send({ type: "conversation.item.input_audio_transcription.completed", item_id: "second", transcript: "第二句。" });
      send({ type: "session.finished" });
    }));
    server.listen(0, "127.0.0.1"); await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("upstream did not bind");
    const persisted: unknown[] = [];
    const usage: AsrUsageEvent[] = [];
    let durationMs: number | undefined;
    const client = await connect({ provider: new ConfiguredRealtimeAsrProvider({ provider: "dashscope",
      baseUrl: `ws://127.0.0.1:${address.port}`, apiKey: "test-key", model: "test-model" }),
      repository: repositoryStub({ appendFinal: async input => { persisted.push(input); },
        finishCapture: async input => { durationMs = input.durationMs; } }), usage: usageMeter(usage) });
    client.ws.send(JSON.stringify({ type: "start" }));
    expect(await client.next()).toMatchObject({ type: "ready" });
    client.ws.send(Buffer.alloc(24_000));
    client.ws.send(Buffer.alloc(24_000));
    client.ws.send(JSON.stringify({ type: "stop" }));
    expect(await client.next()).toMatchObject({ type: "stopping" });
    const expected = [
      { text: "第一句。", startMs: 120, endMs: 1_100 },
      { text: "第二句。", startMs: 1_100, endMs: 1_500 },
    ];
    for (const segment of expected) expect(await client.next()).toMatchObject({ type: "final", ...segment });
    expect(await client.next()).toMatchObject({ type: "completed" });
    expect(persisted).toMatchObject(expected);
    expect(durationMs).toBe(1_500);
    expect(usage).toMatchObject([{ captureId: CAPTURE, durationSeconds: 2 }]);
  });

  it("persists the real provider tail before acknowledging VAD recording stop", async () => {
    const server = createServer(); servers.push(server);
    const upstream = new WebSocketServer({ server }); gateways.push(upstream);
    const sent: string[] = [];
    upstream.on("connection", socket => socket.on("message", raw => {
      const frame = JSON.parse(String(raw)) as { type: string };
      sent.push(frame.type);
      if (frame.type === "session.finish") {
        socket.send(JSON.stringify({ type: "conversation.item.input_audio_transcription.completed", transcript: "最后一句，保存原始标点。" }));
        socket.send(JSON.stringify({ type: "session.finished" }));
      }
      if (frame.type === "input_audio_buffer.commit") socket.send(JSON.stringify({ type: "error", error: { message: "commit disabled in VAD mode" } }));
    }));
    server.listen(0, "127.0.0.1"); await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("upstream did not bind");
    const persisted: string[] = [];
    let finished = false;
    const client = await connect({ provider: new ConfiguredRealtimeAsrProvider({ provider: "dashscope",
      baseUrl: `ws://127.0.0.1:${address.port}`, apiKey: "test-key", model: "test-model" }),
      repository: repositoryStub({ appendFinal: async input => { persisted.push(input.text); },
        finishCapture: async input => { finished = !input.failed; } }), usage: usageMeter([]) });
    client.ws.send(JSON.stringify({ type: "start" }));
    expect(await client.next()).toMatchObject({ type: "ready" });
    client.ws.send(Buffer.alloc(3200));
    client.ws.send(JSON.stringify({ type: "stop" }));
    expect(await client.next()).toMatchObject({ type: "stopping" });
    expect(await client.next()).toMatchObject({ type: "final", text: "最后一句，保存原始标点。" });
    expect(persisted).toEqual(["最后一句，保存原始标点。"]);
    expect(await client.next()).toMatchObject({ type: "completed" });
    expect(finished).toBe(true);
    expect(sent).toContain("session.finish");
    expect(sent).not.toContain("input_audio_buffer.commit");
  });

  it("streams shared provider events, persists final before publish, and meters accepted PCM", async () => {
    const trace: string[] = [];
    const usage: AsrUsageEvent[] = [];
    let handlers: AsrSessionHandlers | undefined;
    let format: unknown;
    let options: unknown;
    const provider: AsrProviderPort = {
      isConfigured: () => true,
      open: async (nextHandlers, audio, nextOptions) => {
        options = nextOptions;
        handlers = nextHandlers;
        format = audio;
        return {
          pushAudio: () => trace.push("audio"),
          commit: () => undefined,
          finish: async () => {
            nextHandlers.onFinal({ text: "最终文本", confidence: null });
          },
          abort: () => trace.push("abort"),
        };
      },
    };
    const repository = repositoryStub({
      appendFinal: async () => { trace.push("persist-final"); },
      finishCapture: async () => { trace.push("finish-capture"); },
    });
    const client = await connect({ provider, repository, usage: usageMeter(usage) });
    client.ws.send(JSON.stringify({ type: "start" }));
    expect(await client.next()).toMatchObject({ type: "ready", captureId: CAPTURE });
    expect(format).toEqual({ sampleRate: 16_000, channels: 1, encoding: "pcm16le" });

    expect(options).toEqual({ turnDetection: "recording", accountingContext: {
      kind: "personal-capture", orgId: ORG, ownerUserId: OWNER,
      transcriptionId: TRANSCRIPTION, captureId: CAPTURE,
    } });
    handlers?.onPartial({ text: "临时文本", confidence: null });
    expect(await client.next()).toMatchObject({ type: "interim", text: "临时文本" });
    client.ws.send(Buffer.alloc(48_000));
    client.ws.send(JSON.stringify({ type: "stop" }));

    const stopping = await client.next();
    const final = await client.next();
    const completed = await client.next();
    expect(stopping).toMatchObject({ type: "stopping" });
    expect(final).toMatchObject({ type: "final", text: "最终文本", startMs: 0, endMs: 1_500 });
    expect(completed).toMatchObject({ type: "completed" });
    expect(trace.indexOf("persist-final")).toBeLessThan(trace.indexOf("finish-capture"));
    expect(usage).toHaveLength(1);
    expect(usage[0]).toMatchObject({ captureId: CAPTURE, durationSeconds: 2 });
    expect(usage[0]?.providerTaskId).toMatch(/^personal:capture-1:asr-provider-session-/);
    client.ws.close();
  });

  it("corrects repeated terms only in opted-in finals without expanding already correct terms", async () => {
    const sessions: AsrSessionHandlers[] = [];
    const persisted: string[] = [];
    const first = await connect({
      provider: {
        isConfigured: () => true,
        open: async handlers => { sessions.push(handlers); return sessionStub(() => undefined); },
      },
      repository: repositoryStub({ appendFinal: async input => { persisted.push(input.text); } }),
      usage: usageMeter([]),
    });
    first.ws.send(JSON.stringify({ type: "start", correction: { from: "北城", to: "北城新区" } }));
    expect(await first.next()).toMatchObject({ type: "ready" });
    const other = new URL(first.ws.url);
    other.searchParams.set("ticket", `${Buffer.from(ORG).toString("base64url")}.other`);
    other.searchParams.set("captureId", "capture-2");
    const second = await openClient(other.href);
    second.ws.send(JSON.stringify({ type: "start" }));
    expect(await second.next()).toMatchObject({ type: "ready" });

    const text = "北城新区，北城，北城。";
    const corrected = "北城新区，北城新区，北城新区。";
    for (const [index, client] of [first, second].entries()) {
      const handlers = sessions[index]!;
      handlers.onPartial({ text, confidence: null });
      expect(await client.next()).toMatchObject({ type: "interim", text });
      expect(persisted).toHaveLength(index);
      handlers.onFinal({ text, confidence: null });
      const expected = client === first ? corrected : text;
      expect(await client.next()).toMatchObject({ type: "final", text: expected });
      expect(persisted[index]).toBe(expected);
      client.ws.send(JSON.stringify({ type: "stop" }));
      expect(await client.next()).toMatchObject({ type: "stopping" });
      expect(await client.next()).toMatchObject({ type: "completed" });
    }
    expect(persisted).toEqual([corrected, text]);
  });

  it.each([
    { from: "北", to: "北城" },
    { from: "北城", to: " " },
    { from: "北城", to: "名".repeat(33) },
    { from: "北城", to: " 北城 " },
    { from: "北\n城", to: "北城" },
    { from: "北.*", to: "北城" },
    { from: "北城", to: "北城新区", global: true },
  ])("rejects invalid correction %# before opening the provider", async correction => {
    let opened = false;
    const client = await connect({
      provider: {
        isConfigured: () => true,
        open: async () => { opened = true; return sessionStub(() => undefined); },
      },
      repository: repositoryStub(), usage: usageMeter([]),
    });
    client.ws.send(JSON.stringify({ type: "start", correction }));
    expect(await client.next()).toMatchObject({ type: "error", reason: "PROTOCOL_ERROR" });
    expect(opened).toBe(false);
  });

  it("rejects a correction first supplied at stop", async () => {
    const client = await connect({
      provider: { isConfigured: () => true, open: async () => sessionStub(() => undefined) },
      repository: repositoryStub(), usage: usageMeter([]),
    });
    client.ws.send(JSON.stringify({ type: "start" }));
    expect(await client.next()).toMatchObject({ type: "ready" });
    client.ws.send(JSON.stringify({ type: "stop", correction: { from: "北城", to: "北城新区" } }));
    expect(await client.next()).toMatchObject({ type: "error", reason: "PROTOCOL_ERROR" });
  });

  it.each([
    { outcome: "commit", inserted: true },
    { outcome: "rollback", inserted: true },
    { outcome: "rollback", inserted: false },
  ])("waits for the tenant transaction and preserves usage on $outcome (inserted=$inserted)", async ({ outcome, inserted }) => {
    const trace: string[] = [];
    const usage: AsrUsageEvent[] = [];
    let releaseCommit!: () => void;
    const commit = new Promise<void>(resolve => { releaseCommit = resolve; });
    const client = await connect({
      provider: { isConfigured: () => true, open: async () => sessionStub(() => undefined) },
      usage: { record: async event => { trace.push("usage"); usage.push(event); return inserted; } },
      repository: repositoryStub({
        finishCapture: async input => { trace.push(input.failed ? "cleanup" : "finish"); },
      }),
      withCompletionTransaction: async (org, work) => {
        trace.push(`begin:${org}`);
        await work();
        trace.push("committing");
        await commit;
        trace.push(outcome);
        if (outcome === "rollback") throw new Error("commit failed");
      },
      observe: event => { trace.push(event.outcome); },
    });
    const frames: string[] = [];
    client.ws.on("message", raw => frames.push(JSON.parse(String(raw)).type));
    client.ws.send(JSON.stringify({ type: "start" }));
    expect(await client.next()).toMatchObject({ type: "ready" });
    client.ws.send(Buffer.alloc(32_000));
    client.ws.send(JSON.stringify({ type: "stop" }));
    expect(await client.next()).toMatchObject({ type: "stopping" });
    const beforeCommit = [`begin:${ORG}`, "usage", "finish", "committing"];
    await expect.poll(() => trace).toEqual(beforeCommit);
    expect(frames).toEqual(["ready", "stopping"]);
    const closed = once(client.ws, "close");
    releaseCommit();
    if (outcome === "commit") {
      expect(await client.next()).toMatchObject({ type: "completed" });
      expect(trace).toEqual([...beforeCommit, "commit", "completed"]);
    } else {
      expect(await client.next()).toMatchObject({ type: "error", reason: "FINISH_TIMEOUT" });
      expect(trace).toEqual([...beforeCommit, "rollback", ...(inserted ? ["usage"] : []), "cleanup", "failed"]);
      if (inserted) expect(usage[1]).toEqual(usage[0]);
    }
    await closed;
    expect(frames).toEqual(["ready", "stopping", outcome === "commit" ? "completed" : "error"]);
    expect(usage[0]).toMatchObject({ providerTaskId: expect.stringMatching(/^personal:capture-1:/), durationSeconds: 1 });
  });

  it("fails once when both the capture update and the usage retry after rollback fail", async () => {
    const trace: string[] = [];
    const tasks: string[] = [];
    const client = await connect({
      provider: { isConfigured: () => true, open: async () => sessionStub(() => undefined) },
      withCompletionTransaction: async (_, work) => {
        trace.push("begin");
        try { await work(); } catch (error) { trace.push("rollback"); throw error; }
      },
      usage: { record: async event => {
        trace.push("usage");
        tasks.push(event.providerTaskId);
        if (tasks.length === 2) throw new Error("audit retry failed");
        return true;
      } },
      repository: repositoryStub({ finishCapture: async input => {
        trace.push(input.failed ? "cleanup" : "finish");
        if (!input.failed) throw new Error("capture update failed");
      } }),
      observe: event => { trace.push(event.outcome); },
    });
    const frames: string[] = [];
    client.ws.on("message", raw => frames.push(JSON.parse(String(raw)).type));
    client.ws.send(JSON.stringify({ type: "start" }));
    expect(await client.next()).toMatchObject({ type: "ready" });
    const closed = once(client.ws, "close");
    client.ws.send(Buffer.alloc(32_000));
    client.ws.send(JSON.stringify({ type: "stop" }));
    expect(await client.next()).toMatchObject({ type: "stopping" });
    expect(await client.next()).toMatchObject({ type: "error", reason: "FINISH_TIMEOUT" });
    await closed;
    expect(frames).toEqual(["ready", "stopping", "error"]);
    expect(trace).toEqual(["begin", "usage", "finish", "rollback", "usage", "cleanup", "failed"]);
    expect(tasks[1]).toBe(tasks[0]);
  });

  it("#1150: stopping after a persisted final completes without rewriting the text", async () => {
    let handlers!: AsrSessionHandlers;
    const persisted: unknown[] = [];
    let finished = 0;
    const provider: AsrProviderPort = {
      isConfigured: () => true,
      open: async next => {
        handlers = next;
        return { pushAudio: () => undefined, commit: () => undefined,
          finish: async () => undefined, abort: () => undefined };
      },
    };
    const client = await connect({ provider, repository: repositoryStub({
      appendFinal: async input => { persisted.push(input); },
      finishCapture: async () => { finished += 1; },
    }), usage: usageMeter([]) });
    client.ws.send(JSON.stringify({ type: "start" }));
    expect(await client.next()).toMatchObject({ type: "ready" });
    handlers.onFinal({ text: "已保存正文", confidence: null });
    expect(await client.next()).toMatchObject({ type: "final", text: "已保存正文" });
    const before = structuredClone(persisted);
    client.ws.send(JSON.stringify({ type: "stop" }));
    expect(await client.next()).toMatchObject({ type: "stopping" });
    expect(await client.next()).toMatchObject({ type: "completed" });
    expect(persisted).toEqual(before);
    expect(persisted).toHaveLength(1);
    expect(finished).toBe(1);
    client.ws.close();
  });

  it("does not swallow an upstream error emitted while stopping", async () => {
    const provider: AsrProviderPort = {
      isConfigured: () => true,
      open: async handlers => ({
        pushAudio: () => undefined,
        commit: () => undefined,
        finish: async () => handlers.onError("ASR_PROVIDER_UNAVAILABLE", "upstream failed"),
        abort: () => undefined,
      }),
    };
    const client = await connect({ provider, repository: repositoryStub(), usage: usageMeter([]) });
    client.ws.send(JSON.stringify({ type: "start" }));
    expect(await client.next()).toMatchObject({ type: "ready" });
    client.ws.send(JSON.stringify({ type: "stop" }));
    expect(await client.next()).toMatchObject({ type: "stopping" });
    expect(await client.next()).toMatchObject({ type: "error", reason: "ASR_PROVIDER_UNAVAILABLE" });
    client.ws.close();
  });

  it("relays recoverable upstream flow without failing the capture", async () => {
    let handlers: AsrSessionHandlers | undefined;
    const provider: AsrProviderPort = {
      isConfigured: () => true,
      open: async nextHandlers => {
        handlers = nextHandlers;
        return sessionStub(() => undefined);
      },
    };
    const client = await connect({ provider, repository: repositoryStub(), usage: usageMeter([]) });
    client.ws.send(JSON.stringify({ type: "start" }));
    expect(await client.next()).toMatchObject({ type: "ready" });
    handlers?.onFlow?.({ state: "slow", source: "upstream", queuedMs: 400 });
    expect(await client.next()).toEqual({ type: "flow", captureId: CAPTURE, state: "slow", source: "upstream", queuedMs: 400 });
    handlers?.onFlow?.({ state: "normal", source: "upstream", queuedMs: 100 });
    expect(await client.next()).toMatchObject({ type: "flow", state: "normal", queuedMs: 100 });
    client.ws.close();
  });

  it("preserves FINISH_TIMEOUT when the shared provider cannot settle the final segment", async () => {
    const provider: AsrProviderPort = {
      isConfigured: () => true,
      open: async handlers => ({
        ...sessionStub(() => undefined),
        finish: async () => handlers.onError(
          "ASR_PROVIDER_UNAVAILABLE",
          "upstream did not settle the final segment in time",
        ),
      }),
    };
    const client = await connect({ provider, repository: repositoryStub(), usage: usageMeter([]) });
    client.ws.send(JSON.stringify({ type: "start" }));
    expect(await client.next()).toMatchObject({ type: "ready" });
    client.ws.send(JSON.stringify({ type: "stop" }));
    expect(await client.next()).toMatchObject({ type: "stopping" });
    expect(await client.next()).toMatchObject({ type: "error", reason: "FINISH_TIMEOUT" });
    client.ws.close();
  });

  it("maps provider reasons outside the personal BoardX contract to provider unavailable", async () => {
    const provider: AsrProviderPort = {
      isConfigured: () => true,
      open: async handlers => ({
        ...sessionStub(() => undefined),
        finish: async () => handlers.onError("AUDIO_FORMAT_REJECTED", "upstream format detail"),
      }),
    };
    const client = await connect({ provider, repository: repositoryStub(), usage: usageMeter([]) });
    client.ws.send(JSON.stringify({ type: "start" }));
    expect(await client.next()).toMatchObject({ type: "ready" });
    client.ws.send(JSON.stringify({ type: "stop" }));
    expect(await client.next()).toMatchObject({ type: "stopping" });
    expect(await client.next()).toMatchObject({ type: "error", reason: "ASR_PROVIDER_UNAVAILABLE" });
    client.ws.close();
  });

  it("aborts a provider that finishes opening after the browser disconnects", async () => {
    let resolveOpen: ((session: ReturnType<typeof sessionStub>) => void) | undefined;
    let aborted = false;
    const provider: AsrProviderPort = {
      isConfigured: () => true,
      open: () => new Promise(resolve => { resolveOpen = resolve; }),
    };
    const client = await connect({ provider, repository: repositoryStub(), usage: usageMeter([]) });
    client.ws.send(JSON.stringify({ type: "start" }));
    client.ws.close();
    await once(client.ws, "close");
    resolveOpen?.(sessionStub(() => { aborted = true; }));
    await expect.poll(() => aborted).toBe(true);
  });

  it("rejects more than one second of audio while the provider is still opening", async () => {
    const provider: AsrProviderPort = {
      isConfigured: () => true,
      open: () => new Promise(() => undefined),
    };
    const client = await connect({ provider, repository: repositoryStub(), usage: usageMeter([]) });
    client.ws.send(JSON.stringify({ type: "start" }));
    for (let frame = 0; frame < 76; frame += 1) client.ws.send(Buffer.alloc(2_560));

    expect(await client.next()).toMatchObject({ type: "error", reason: "AUDIO_BACKPRESSURE" });
    client.ws.close();
  });

  it("closes and aborts immediately when final persistence and cleanup both fail", async () => {
    let handlers: AsrSessionHandlers | undefined;
    let aborted = false;
    const provider: AsrProviderPort = {
      isConfigured: () => true,
      open: async nextHandlers => {
        handlers = nextHandlers;
        return sessionStub(() => { aborted = true; });
      },
    };
    const repository = repositoryStub({
      appendFinal: async () => { throw new Error("append failed"); },
      finishCapture: async () => { throw new Error("cleanup failed"); },
    });
    const client = await connect({ provider, repository, usage: usageMeter([]) });
    client.ws.send(JSON.stringify({ type: "start" }));
    expect(await client.next()).toMatchObject({ type: "ready" });

    handlers?.onFinal({ text: "不得发布", confidence: null });

    expect(await client.next()).toMatchObject({ type: "error", reason: "FINISH_TIMEOUT" });
    await once(client.ws, "close");
    expect(aborted).toBe(true);
  });

  it("aborts a finishing provider when the browser disconnects", async () => {
    let aborted = false;
    let resolveFinish: (() => void) | undefined;
    const provider: AsrProviderPort = {
      isConfigured: () => true,
      open: async () => ({
        ...sessionStub(() => { aborted = true; }),
        finish: () => new Promise<void>(resolve => { resolveFinish = resolve; }),
      }),
    };
    const client = await connect({ provider, repository: repositoryStub(), usage: usageMeter([]) });
    client.ws.send(JSON.stringify({ type: "start" }));
    expect(await client.next()).toMatchObject({ type: "ready" });
    client.ws.send(JSON.stringify({ type: "stop" }));
    expect(await client.next()).toMatchObject({ type: "stopping" });

    client.ws.close();
    await once(client.ws, "close");
    await expect.poll(() => aborted).toBe(true);
    resolveFinish?.();
  });
});

async function connect(input: Omit<PersonalRealtimeAsrGatewayDeps, "tickets" | "ids">) {
  const server = createServer();
  servers.push(server);
  let sequence = 0;
  gateways.push(attachPersonalRealtimeAsrGateway(server, {
    ...input,
    ids: { next: prefix => `${prefix}-${++sequence}` } satisfies IdGenerator,
    tickets: {
      issue: async ticket => ticket,
      consume: async ({ captureId }) => ({
        ok: true,
        ticketHash: "hash",
        orgId: ORG,
        ownerUserId: OWNER,
        transcriptionId: TRANSCRIPTION,
        captureId,
        expiresAtMs: Date.now() + 60_000,
      }),
    } satisfies RealtimeAsrTicketStore,
  }));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("test server did not bind");
  const ticket = `${Buffer.from(ORG).toString("base64url")}.secret`;
  return openClient(
    `ws://127.0.0.1:${address.port}/recording/sessions/${TRANSCRIPTION}/asr-stream?captureId=${CAPTURE}&ticket=${ticket}`,
  );
}

async function openClient(url: string): Promise<{ ws: WebSocket; next: () => Promise<Record<string, unknown>> }> {
  const client = new WebSocket(url);
  clients.push(client);
  await once(client, "open");
  const frames: Record<string, unknown>[] = [];
  const waiters: Array<(frame: Record<string, unknown>) => void> = [];
  client.on("message", raw => {
    const frame = JSON.parse(String(raw)) as Record<string, unknown>;
    const waiter = waiters.shift();
    if (waiter) waiter(frame); else frames.push(frame);
  });
  return {
    ws: client,
    next: () => {
      const frame = frames.shift();
      if (frame) return Promise.resolve(frame);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("timed out waiting for ASR frame")), 2_000);
        waiters.push(next => { clearTimeout(timer); resolve(next); });
      });
    },
  };
}

function usageMeter(events: AsrUsageEvent[]): AsrUsageMeter {
  return { record: async event => { events.push(event); return true; } };
}

function sessionStub(abort: () => void) {
  return {
    pushAudio: () => undefined,
    commit: () => undefined,
    finish: async () => undefined,
    abort,
  };
}

function repositoryStub(overrides: Partial<PersonalTranscriptionRepository> = {}): PersonalTranscriptionRepository {
  return {
    create: async () => { throw new Error("not used"); },
    listOwned: async () => ({ items: [], nextCursor: null }),
    listOwnedTags: async () => [],
    readOwned: async () => undefined,
    hasActiveCapture: async () => false,
    replaceContent: async () => undefined,
    updateMetadataOwned: async () => ({ kind: "not_found" }),
    stopActiveOwned: async () => ({ kind: "not_found" }),
    deleteOwned: async () => ({ kind: "not_found" }),
    startCapture: async () => undefined,
    appendFinal: async () => undefined,
    finishCapture: async () => undefined,
    ...overrides,
  };
}
