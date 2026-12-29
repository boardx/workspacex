import { notifyCreditFailure } from "./credit-guidance";
/**
 * live-asr-draft.ts —— issue #726：composer 麦克风按钮的语音转录，**不落库**。
 *
 * 姊妹文件是 `live-asr.ts`（issue #466，`WS /recording/sessions/:sessionId/asr-stream`）。
 * 两者共享同一段真实采音代码（`live-recording.ts` 的 `startCapture`），走的是**不同**
 * 的 WS 面：这个文件打的是 `WS /chat/asr-draft`（契约见 `packages/contracts/src/chat.ts`
 * 的 `streamOperations.streamAsrDraft`），没有 sessionId、没有 messageId，转录结果只回给
 * 发起请求的浏览器、填进 composer 输入框，不产生任何 `recording_segments` 行。
 *
 * ## 这个文件同样不认识任何 ASR 厂商
 *
 * 与 `live-asr.ts` 相同的理由：上游是谁、key 是什么，浏览器永远不知道——服务端代理
 * 是这条面存在的全部理由（`apps/api/src/interface/ws/asr-draft.gateway.ts` 头注）。
 */
import { chat } from "@repo/contracts";
import type { z } from "zod";
import { apiWebSocketUrl, getStoredSessionToken, waitForSocketOpen } from "./api-client";
import { startCapture, type CaptureHandle } from "./live-recording";
import { pcm16Level } from "./pcm-audio-level";
import { createAudioBackpressureTracker } from "./realtime-asr-flow";

export { pcm16Level } from "./pcm-audio-level";

export type AsrDraftErrorReason = z.infer<typeof chat.ChatAsrDraftErrorReason>;

const STREAM = chat.streamOperations.streamAsrDraft;
/** Browser stop has a 20s bound even if the provider never sends its terminal receipt. */
export const ASR_DRAFT_STOP_TIMEOUT_MS = 20_000;

export interface AsrDraftStreamHandlers {
  /** Long-running sessions can opt into the recording client's bounded PCM queue. */
  readonly onBackpressure?: () => void;
  readonly onInputEnded?: () => void;
  readonly onPartial: (text: string) => void;
  /** 与 `live-asr.ts` 的 `onFinal` 不同：这里没有 `segmentId`——这段文本从未落库。 */
  readonly onFinal: (text: string) => void;
  readonly onError: (reason: AsrDraftErrorReason) => void;
  readonly onFinished: () => void;
  /**
   * TW-P0-5⑥ —— composer 录音态的「音量指示」。每一帧真实采到的 PCM16
   * （`capture.onFrame`，见下方）都会算一次 RMS 并回调一次，不是伪造的动画曲线。
   * 可选：不传（既有调用方 `use-asr-draft.ts` 之外的任何调用方）行为逐字节不变。
   */
  readonly onLevel?: (level: number) => void;
}

export interface AsrDraftStreamHandle {
  /** 停止采音、冲掉缓冲、等服务端确认收尾，然后收线。 */
  stop: () => Promise<void>;
  /** Unmount / withdrawal only. Suppress late transcripts and release the socket immediately. */
  cancel?: () => void;
}

/**
 * 起一整条「采音 → WS → 草稿转录」。
 *
 * 失败一律以**具名**状态报出，绝不返回一个"看起来在录"的句柄——与 `live-asr.ts`/
 * `live-recording.ts` 同一条纪律。麦克风权限被拒绝、没有设备、浏览器不支持采音——
 * 这些都在 `startCapture()` 里已经有具名的 `LiveRecordingError`，这里原样透传，
 * 不重新发明第二套错误分类。
 */
export async function openAsrDraftStream(
  handlers: AsrDraftStreamHandlers,
  deps: {
    sessionToken?: string | null;
    capture?: () => Promise<CaptureHandle>;
    handshakeTimeoutMs?: number;
    /** 选中的输入设备（contract.md §7.1）；透传给 `startCapture`。空/未传 = 系统默认。 */
    deviceId?: string;
    muted?: () => boolean;
    signal?: AbortSignal;
  } = {},
): Promise<AsrDraftStreamHandle> {
  const token = deps.sessionToken !== undefined ? deps.sessionToken : getStoredSessionToken();
  if (!token) throw new Error("a session token is required to open the ASR draft stream");
  if (deps.signal?.aborted) throw new DOMException("Cancelled", "AbortError");

  const url = apiWebSocketUrl(STREAM.path);
  // bearer 走子协议，不走 query string——与 `live-asr.ts` 同一条理由（query 会进
  // access log / Referer / 浏览器历史）。
  const socket = new WebSocket(url, [`${STREAM.bearerSubprotocolPrefix}${token}`]);
  socket.binaryType = "arraybuffer";
  const abort = () => socket.close();
  deps.signal?.addEventListener("abort", abort, { once: true });

  // #753 —— 握手只等 open/error 不够：反代把这条 WS 面路由错的时候，连接会安静地
  // 半开着，既不 open 也不 error，界面就会永远卡在"点了没反应"。加超时兜底，见
  // `api-client.ts` 的 `waitForSocketOpen` 头注。
  try { await waitForSocketOpen(
    socket,
    () => new Error("asr_draft_stream_handshake_failed"),
    deps.handshakeTimeoutMs,
  ); } catch (error) {
    deps.signal?.removeEventListener("abort", abort);
    socket.close();
    throw error;
  }
  if (deps.signal?.aborted) {
    deps.signal.removeEventListener("abort", abort);
    socket.close();
    throw new DOMException("Cancelled", "AbortError");
  }

  // A terminal server event owns cleanup even if the UI has already discarded its handle.
  const capturePromise = Promise.resolve().then(() =>
    (deps.capture ?? (() => startCapture({ deviceId: deps.deviceId, onInputEnded: handlers.onInputEnded })))());
  let captureStopped: Promise<void> | null = null;
  const stopCapture = () => captureStopped ??= capturePromise.then((capture) => capture.stop());
  let terminal = false;
  let cancelled = false;
  let captureFailed = false;
  let finishSent = false;
  let notified = false;
  let terminalReason: AsrDraftErrorReason | undefined;
  let resolveTerminal!: () => void;
  const terminalDone = new Promise<void>((resolve) => { resolveTerminal = resolve; });
  const notify = () => {
    if (notified) return;
    deps.signal?.removeEventListener("abort", abort);
    notified = true; socket.close();
    if (!captureFailed && !cancelled) {
      if (terminalReason) handlers.onError(terminalReason);
      else handlers.onFinished();
    }
    resolveTerminal();
  };
  const finish = (reason?: AsrDraftErrorReason) => {
    if (terminal) return;
    terminal = true;
    terminalReason = reason;
    void stopCapture().catch(() => {
      terminalReason ??= "ASR_PROVIDER_UNAVAILABLE";
    }).then(notify);
  };

  socket.addEventListener("message", (event) => {
    if (terminal) return;
    const parsed = STREAM.server.safeParse(safeJson(String(event.data)));
    if (!parsed.success) return finish("ASR_PROVIDER_UNAVAILABLE");
    const frame = parsed.data;
    if (frame.type === "asr.partial") return handlers.onPartial(frame.text);
    if (frame.type === "asr.final") return handlers.onFinal(frame.text);
    if (frame.type === "asr.error") { notifyCreditFailure(frame.credit ?? {code:frame.reason}); return finish(frame.reason); }
    // The gateway only acknowledges an explicit finish. An unsolicited terminal frame
    // is a lost connection and must go through the same recovery path as a socket close.
    finish(finishSent ? undefined : "ASR_PROVIDER_UNAVAILABLE");
  });
  socket.addEventListener("close", () => finish("ASR_PROVIDER_UNAVAILABLE"));
  socket.addEventListener("error", () => finish("ASR_PROVIDER_UNAVAILABLE"));

  let capture: CaptureHandle;
  try {
    capture = await capturePromise;
  } catch (error) {
    deps.signal?.removeEventListener("abort", abort);
    captureFailed = true;
    terminal = true;
    socket.close();
    resolveTerminal();
    throw error;
  }
  if (terminal) {
    await terminalDone;
    throw new Error(terminalReason === "CREDIT_REQUIRED" || terminalReason === "CREDIT_ACCOUNTING_UNAVAILABLE" ? terminalReason : "asr_draft_stream_closed_during_capture_start");
  }
  // Cancellation owns startup only. Established streams must flush via handle.stop().
  deps.signal?.removeEventListener("abort", abort);
  socket.send(JSON.stringify({ type: "asr.start" }));
  const backlog = handlers.onBackpressure && createAudioBackpressureTracker();
  capture.onFrame((samples) => {
    if (terminal) return;
    const frame = deps.muted?.() ? new Int16Array(samples.length) : samples;
    handlers.onLevel?.(pcm16Level(frame));
    if (socket.readyState !== WebSocket.OPEN) return;
    if (backlog?.observe(socket.bufferedAmount, frame.byteLength).terminal) {
      finish("ASR_PROVIDER_UNAVAILABLE");
      handlers.onBackpressure?.();
      return;
    }
    socket.send(frame.buffer.slice(frame.byteOffset, frame.byteOffset + frame.byteLength));
  });

  let stopping: Promise<void> | null = null;
  return {
    cancel: () => {
      cancelled = true;
      finish();
      socket.close();
    },
    stop: () => {
      if (stopping) return stopping;
      const timeout = setTimeout(() => {
        if (!terminal) { terminal = true; terminalReason = "ASR_PROVIDER_UNAVAILABLE"; }
        // A received terminal receipt stays authoritative if capture cleanup stalls.
        notify();
      }, ASR_DRAFT_STOP_TIMEOUT_MS);
      const operation = (async () => {
        try {
          await stopCapture();
          if (!terminal && socket.readyState === WebSocket.OPEN) {
            // Set the flag before sending so even a synchronous ACK belongs to this request.
            finishSent = true;
            socket.send(JSON.stringify({ type: "asr.finish" }));
          } else {
            finish("ASR_PROVIDER_UNAVAILABLE");
          }
        } catch {
          finish("ASR_PROVIDER_UNAVAILABLE");
        }
        await terminalDone;
      })();
      stopping = Promise.race([operation, terminalDone]).finally(() => clearTimeout(timeout));
      return stopping;
    },
  };
}

function safeJson(text: string): unknown {
  try { return JSON.parse(text); } catch { return null; }
}
