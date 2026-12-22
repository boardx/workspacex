/**
 * issue #726 —— `WS /chat/asr-draft`：composer 麦克风的草稿 ASR 面。
 *
 * 只起一个裸 `http.Server` + `attachAsrDraftGateway`，用假的 `PrincipalResolverPort`/
 * `AsrProviderPort` 驱动——不需要数据库、不需要 recording_sessions，这正是这条面与
 * 姊妹面（`asr-stream.gateway.ts`，需要真实会话/项目角色）的核心区别，也是测试能这么
 * 轻量的原因。
 */
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WebSocket } from "ws";
import { chat as C } from "@repo/contracts";
import { attachAsrDraftGateway } from "../../src/interface/ws/asr-draft.gateway";
import { AsrNotConfiguredError, type AsrProviderPort, type AsrSession, type AsrSessionHandlers } from "../../src/application/recording/asr-ports";
import { CreditConsumptionError } from "../../src/application/billing/credit-consumption";
import type { PrincipalResolverPort } from "../../src/application/ports/principal-resolver.port";

const BEARER_PREFIX = C.streamOperations.streamAsrDraft.bearerSubprotocolPrefix;
const VALID_TOKEN = "valid-session-token";

class FakePrincipalResolver implements PrincipalResolverPort {
  async resolve(headers: { authorization?: string }) {
    const token = headers.authorization?.replace(/^Bearer /, "");
    if (token !== VALID_TOKEN) return null;
    return { userId: "user-1", orgId: "org-1" } as never;
  }
}

class FakeAsrProvider implements AsrProviderPort {
  configured = true;
  lastHandlers: AsrSessionHandlers | null = null;

  isConfigured(): boolean {
    return this.configured;
  }

  async open(handlers: AsrSessionHandlers): Promise<AsrSession> {
    if (!this.configured) throw new AsrNotConfiguredError("KERNEL_ASR_PROVIDER");
    this.lastHandlers = handlers;
    return {
      pushAudio: () => {},
      commit: () => {},
      finish: async () => { handlers.onClosed(); },
      abort: () => {},
    };
  }
}

function listen(server: Server): Promise<number> {
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve((server.address() as AddressInfo).port));
  });
}

function connect(port: number, protocols?: string[]): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}${C.streamOperations.streamAsrDraft.path}`, protocols);
    ws.once("open", () => resolve(ws));
    ws.once("error", reject);
  });
}

function nextFrame(ws: WebSocket): Promise<unknown> {
  return new Promise((resolve) => {
    ws.once("message", (raw) => resolve(JSON.parse(String(raw))));
  });
}

function nextClose(ws: WebSocket): Promise<{ code: number }> {
  return new Promise((resolve) => {
    ws.once("close", (code) => resolve({ code }));
  });
}

describe("WS /chat/asr-draft (issue #726)", () => {
  let server: Server;
  let gateway: ReturnType<typeof attachAsrDraftGateway>;
  let port: number;
  let provider: FakeAsrProvider;

  beforeEach(async () => {
    server = createServer();
    provider = new FakeAsrProvider();
    gateway = attachAsrDraftGateway(server, { principals: new FakePrincipalResolver(), asr: provider });
    port = await listen(server);
  });

  afterEach(async () => {
    for (const socket of gateway.clients) socket.terminate();
    gateway.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  async function startPendingDraft() {
    let admit!: (session: AsrSession) => void;
    let refuse!: (error: Error) => void;
    const pending = new Promise<AsrSession>((resolve, reject) => { admit = resolve; refuse = reject; });
    const open = vi.spyOn(provider as AsrProviderPort, "open").mockReturnValue(pending);
    const ws = await connect(port, [`${BEARER_PREFIX}${VALID_TOKEN}`]);
    const frames: unknown[] = [];
    ws.on("message", (data) => frames.push(JSON.parse(String(data))));
    // Observe delivery on the server side so the test cannot race the handshake.
    const [peer] = gateway.clients;
    const closed = Promise.all([nextClose(ws), nextClose(peer!)]);
    const finishReceived = new Promise<void>((resolve) => {
      peer!.on("message", (data, binary) => {
        if (!binary && JSON.parse(String(data)).type === "asr.finish") resolve();
      });
    });
    ws.send(JSON.stringify({ type: "asr.start" }));
    ws.send(Buffer.from([1, 2]));
    ws.send(Buffer.from([3, 4]));
    ws.send(JSON.stringify({ type: "asr.finish" }));
    await finishReceived;
    return { ws, closed, frames, open, admit, refuse };
  }

  it("flushes a short draft in order and delivers its final before acknowledging finish", async () => {
    const { ws, closed, frames, open, admit } = await startPendingDraft();
    const audio: number[] = [];
    const finish = vi.fn(async () => {
      open.mock.calls[0]![0].onFinal({ text: audio.join(""), confidence: null });
    });
    ws.send(JSON.stringify({ type: "asr.finish" }));
    admit({ pushAudio: frame => audio.push(...frame), finish, abort: vi.fn(), commit: vi.fn() });
    await closed;
    expect(open).toHaveBeenCalledOnce();
    expect(open.mock.calls[0]![2]?.accountingContext).toEqual({ kind: "draft", userId: "user-1", orgId: "org-1" });
    expect(finish).toHaveBeenCalledOnce();
    expect(frames).toEqual([{ type: "asr.final", text: "1234" }, { type: "asr.finished" }]);
  });

  it("reports a delayed credit refusal instead of acknowledging an empty draft", async () => {
    const { closed, frames, refuse } = await startPendingDraft();
    refuse(new CreditConsumptionError("credit_required", "user", "user-1"));
    await closed;
    expect(frames).toEqual([expect.objectContaining({ type: "asr.error", reason: "CREDIT_REQUIRED" })]);
  });

  it("cancels admission and discards queued audio when the browser closes during startup", async () => {
    const { ws, closed, frames, open, admit } = await startPendingDraft();
    ws.close();
    await closed;
    const session = { pushAudio: vi.fn(), finish: vi.fn(async () => {}), abort: vi.fn(), commit: vi.fn() };
    admit(session);
    await expect.poll(() => session.abort.mock.calls.length).toBe(1);
    expect(open.mock.calls[0]![2]?.signal?.aborted).toBe(true);
    expect(session.pushAudio).not.toHaveBeenCalled();
    expect(session.finish).not.toHaveBeenCalled();
    expect(frames).toEqual([]);
  });

  it("refuses the handshake (no WS connection) when no bearer subprotocol is offered", async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}${C.streamOperations.streamAsrDraft.path}`);
    const failure = await new Promise<Error>((resolve) => ws.once("error", resolve));
    expect(failure).toBeDefined();
  });

  it("refuses the handshake when the bearer token does not resolve to a principal", async () => {
    const ws = new WebSocket(
      `ws://127.0.0.1:${port}${C.streamOperations.streamAsrDraft.path}`,
      [`${BEARER_PREFIX}not-a-real-token`],
    );
    const failure = await new Promise<Error>((resolve) => ws.once("error", resolve));
    expect(failure).toBeDefined();
  });

  it("streams asr.partial then asr.final WITHOUT a segmentId — the draft never touches the database", async () => {
    const ws = await connect(port, [`${BEARER_PREFIX}${VALID_TOKEN}`]);
    ws.send(JSON.stringify({ type: "asr.start" }));
    await new Promise((resolve) => setTimeout(resolve, 20)); // let `open()` resolve

    provider.lastHandlers?.onPartial({ text: "你好", confidence: null });
    const partial = await nextFrame(ws);
    expect(partial).toEqual({ type: "asr.partial", text: "你好" });

    provider.lastHandlers?.onFinal({ text: "你好世界", confidence: 0.9 });
    const final = await nextFrame(ws);
    // ⚠ 核心断言：草稿流的 `asr.final` 没有 `segmentId` —— 与姊妹面
    //   `asr-stream.gateway.ts` 的 `asr.final`（必带落库后的 segmentId）刻意不同。
    expect(final).toEqual({ type: "asr.final", text: "你好世界" });
    expect(final).not.toHaveProperty("segmentId");

    ws.close();
  });

  it("reports ASR_NOT_CONFIGURED honestly instead of silently failing when the provider isn't configured", async () => {
    provider.configured = false;
    const ws = await connect(port, [`${BEARER_PREFIX}${VALID_TOKEN}`]);
    ws.send(JSON.stringify({ type: "asr.start" }));

    const frame = await nextFrame(ws);
    expect(frame).toEqual({ type: "asr.error", reason: "ASR_NOT_CONFIGURED" });
    await nextClose(ws);
  });

  it("finishes cleanly on asr.finish without waiting on any persistence queue", async () => {
    const ws = await connect(port, [`${BEARER_PREFIX}${VALID_TOKEN}`]);
    ws.send(JSON.stringify({ type: "asr.start" }));
    await new Promise((resolve) => setTimeout(resolve, 20));

    ws.send(JSON.stringify({ type: "asr.finish" }));
    const frame = await nextFrame(ws);
    expect(frame).toEqual({ type: "asr.finished" });
    await nextClose(ws);
  });
});
