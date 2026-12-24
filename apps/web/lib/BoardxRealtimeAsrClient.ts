import { notifyCreditFailure } from "./credit-guidance";
import { personalRealtimeTranscription as C } from "@repo/contracts";
import { apiRequest, apiWebSocketUrl, waitForSocketOpen } from "./api-client";
import { stopPersonalTranscription } from "./live-personal-transcriptions";
import { startPcmAudioWorklet, type PcmAudioWorkletHandle } from "./PcmAudioWorklet";
import type { RecordingFailure } from "./live-recording";
import { pcm16Level } from "./pcm-audio-level";
import { createAudioBackpressureTracker, combinedFlowState, type RealtimeAsrFlowState } from "./realtime-asr-flow";
import type {
  PersonalTermCorrection, RealtimeAsrFinalEvent, RealtimeAsrFlowEvent, RealtimeAsrStreamError, RealtimeAsrStreamState, RealtimeAsrTicket,
} from "./realtime-asr.types";

type FailureReason = RealtimeAsrStreamError | "CONNECTION_FAILED" | RecordingFailure;
type FlowEvent = RealtimeAsrFlowEvent | {
  readonly type: "flow";
  readonly state: RealtimeAsrFlowState;
  readonly source: "browser";
  readonly queuedMs: number;
};

export interface BoardxRealtimeAsrHandlers {
  /** Report only the actual route selected by the gateway, never the ticket. */
  onTransport?(transport: "local" | "cloud"): void;
  onInterim(text: string): void;
  onFinal(event: RealtimeAsrFinalEvent): void;
  onLevel?(level: number): void;
  onFlow?(event: FlowEvent): void;
  onState(state: RealtimeAsrStreamState): void;
  onError(reason: FailureReason): void;
}

export interface BoardxRealtimeAsrHandle {
  readonly captureId: string;
  stop(): Promise<void>;
}

export async function issuePersonalRealtimeAsrTicket(
  sessionId: string,
  sessionToken?: string | null,
  signal?: AbortSignal,
): Promise<RealtimeAsrTicket> {
  const input = C.operations.issueRealtimeAsrTicket.in.parse({ sessionId });
  const path = C.operations.issueRealtimeAsrTicket.path.replace(":sessionId", encodeURIComponent(input.sessionId));
  const raw = await apiRequest<unknown>(path, {
    method: C.operations.issueRealtimeAsrTicket.method,
    sessionToken,
    signal,
  });
  return C.operations.issueRealtimeAsrTicket.out.parse(raw);
}

export async function openBoardxRealtimeAsr(
  sessionId: string,
  deps: {
    readonly sessionToken?: string | null;
    readonly signal?: AbortSignal;
    readonly deviceId?: string;
    readonly correction?: PersonalTermCorrection;
    readonly handlers: BoardxRealtimeAsrHandlers;
    readonly issueTicket?: (sessionId: string, sessionToken?: string | null, signal?: AbortSignal) => Promise<RealtimeAsrTicket>;
    readonly createSocket?: (url: string) => WebSocket;
    readonly capture?: typeof startPcmAudioWorklet;
    readonly cleanupCapture?: (sessionId: string, sessionToken?: string | null, captureId?: string) => Promise<unknown>;
    readonly handshakeTimeoutMs?: number;
    readonly finishTimeoutMs?: number;
  },
): Promise<BoardxRealtimeAsrHandle> {
  deps.signal?.throwIfAborted();
  const start = C.RealtimeAsrClientEvent.parse({ type: "start", correction: deps.correction });
  deps.handlers.onState("connecting");
  const startupTimeoutMs = deps.handshakeTimeoutMs ?? 15_000;
  const releaseReservation = async ({ captureId }: RealtimeAsrTicket) => {
    // Never fall back to the unscoped stop endpoint for a malformed ticket.
    if (!captureId) return;
    try {
      const cleanup = deps.cleanupCapture ?? stopPersonalTranscription;
      await abortable(cleanup(sessionId, deps.sessionToken, captureId), deps.signal, Math.min(1_500, startupTimeoutMs));
    } catch {
      // A failed or stalled recovery request must not mask the startup failure.
    }
  };

  // Aborting the reservation POST cannot undo a server commit. Keep its eventual
  // response so cancellation/timeout can release exactly that capture.
  const ticketRequest = (deps.issueTicket ?? issuePersonalRealtimeAsrTicket)(sessionId, deps.sessionToken);
  let ticket: RealtimeAsrTicket;
  try {
    ticket = await abortable(ticketRequest, deps.signal, startupTimeoutMs);
  } catch (error) {
    void ticketRequest.then(releaseReservation, () => undefined);
    throw error;
  }

  let connecting: WebSocket | undefined;
  try {
    deps.signal?.throwIfAborted();
    const url = new URL(apiWebSocketUrl(ticket.websocketPath));
    if (!ticket.captureId || !ticket.ticket || !ticket.websocketPath.startsWith("/") ||
        url.origin !== new URL(apiWebSocketUrl("/")).origin || url.username || url.password) {
      throw new Error("PROTOCOL_ERROR");
    }
    url.searchParams.set(C.streamOperation.ticketQueryParameter, ticket.ticket);
    deps.handlers.onTransport?.(ticket.ticket.startsWith("local-asr-") ? "local" : "cloud");
    connecting = (deps.createSocket ?? ((target) => new WebSocket(target)))(url.toString());
    connecting.binaryType = "arraybuffer";
    await abortable(waitForSocketOpen(connecting, () => new Error("personal_realtime_asr_handshake_failed"), deps.handshakeTimeoutMs), deps.signal);
  } catch (error) {
    connecting?.close();
    await releaseReservation(ticket);
    if (error instanceof Error && error.message === "ws_handshake_timeout") throw new Error("START_TIMEOUT");
    throw error;
  }

  const socket = connecting;
  const microphoneStartup = new AbortController();
  const backlog = createAudioBackpressureTracker();
  let browserFlow: RealtimeAsrFlowState = "normal";
  let upstreamFlow: RealtimeAsrFlowState = "normal";
  function emitFlow(event: FlowEvent) {
    const previous = combinedFlowState(browserFlow, upstreamFlow);
    if (event.source === "browser") browserFlow = event.state;
    else upstreamFlow = event.state;
    if (combinedFlowState(browserFlow, upstreamFlow) !== previous) deps.handlers.onFlow?.(event);
  }

  let capture: PcmAudioWorkletHandle | undefined;
  let captureStopped = false;
  function stopCapture() {
    if (!capture || captureStopped) return Promise.resolve();
    // Flushing can synchronously publish a tail frame and re-enter failure cleanup.
    captureStopped = true;
    try { return capture.stop(); }
    catch (error) { return Promise.reject(error); }
  }

  let readyResolve!: () => void;
  let readyReject!: (error: Error) => void;
  const providerReady = new Promise<void>((resolve, reject) => {
    readyResolve = resolve;
    readyReject = reject;
  });
  // A synchronous startup send failure may occur before we can await readiness.
  void providerReady.catch(() => undefined);
  let completedResolve!: () => void;
  let completedReject!: (error: Error) => void;
  const completion = new Promise<void>((resolve, reject) => {
    completedResolve = resolve;
    completedReject = reject;
  });
  // The server may fail before the first stop caller starts awaiting this promise.
  void completion.catch(() => undefined);
  let live = false;
  let stopping = false;
  let terminal = false;
  let failure: Error | undefined;
  let finishTimer: ReturnType<typeof setTimeout> | undefined;
  function terminate(error?: Error, reason?: FailureReason) {
    if (terminal) return;
    terminal = true;
    clearTimeout(finishTimer);
    deps.signal?.removeEventListener("abort", abortStartup);
    failure = error ?? (live ? undefined : new Error("ASR completed before capture started"));
    if (failure) {
      readyReject(failure);
      completedReject(failure);
    } else {
      completedResolve();
    }
    if (!live) microphoneStartup.abort();
    void stopCapture().catch(() => undefined);
    socket.close();
    deps.handlers.onLevel?.(0);
    if (reason) {
      deps.handlers.onState("error");
      deps.handlers.onError(reason);
    } else if (!failure) {
      deps.handlers.onState("idle");
    }
  }
  function abortStartup() { terminate(new Error("ASR_START_CANCELLED")); }
  function connectionFailed() { terminate(new Error("CONNECTION_FAILED"), "CONNECTION_FAILED"); }

  deps.signal?.addEventListener("abort", abortStartup, { once: true });
  socket.addEventListener("message", (event) => {
    if (terminal) return;
    const parsed = C.RealtimeAsrServerEvent.safeParse(safeJson(String(event.data)));
    if (!parsed.success || (parsed.data.captureId !== null && parsed.data.captureId !== ticket.captureId)) {
      terminate(new Error("PROTOCOL_ERROR"), "PROTOCOL_ERROR");
      return;
    }
    const frame = parsed.data;
    switch (frame.type) {
      case "ready": return readyResolve();
      case "interim": return deps.handlers.onInterim(frame.text);
      case "final": return deps.handlers.onFinal(frame);
      case "flow": return emitFlow(frame);
      case "stopping":
        if (!stopping) deps.handlers.onState("stopping");
        return;
      case "error":
        notifyCreditFailure(frame.credit ?? { code: frame.reason });
        return terminate(new Error(frame.reason), frame.reason);
      case "completed": return terminate();
    }
  });
  socket.addEventListener("close", connectionFailed);
  socket.addEventListener("error", connectionFailed);

  function publishFrame(frame: ArrayBuffer) {
    if (terminal || socket.readyState !== socket.OPEN) return;
    const nextFlow = backlog.observe(socket.bufferedAmount, frame.byteLength);
    if (nextFlow.terminal) return terminate(new Error("AUDIO_BACKPRESSURE"), "AUDIO_BACKPRESSURE");
    if (nextFlow.state !== browserFlow) {
      emitFlow({ type: "flow", source: "browser", state: nextFlow.state, queuedMs: nextFlow.queuedMs });
    }
    deps.handlers.onLevel?.(pcm16Level(new Int16Array(frame)));
    try { socket.send(frame); }
    catch { connectionFailed(); }
  }

  try {
    deps.signal?.throwIfAborted();
    socket.send(JSON.stringify(start));
    await abortable(providerReady, deps.signal, startupTimeoutMs);
    if (terminal) throw failure;
    const acquiring = (deps.capture ?? startPcmAudioWorklet)({
      deviceId: deps.deviceId, signal: microphoneStartup.signal,
    }).then((acquired) => {
      capture = acquired;
      if (terminal) void stopCapture().catch(() => undefined);
      return acquired;
    });
    const acquired = await abortable(acquiring, microphoneStartup.signal);
    if (terminal) throw failure;
    if (socket.readyState !== socket.OPEN) throw new Error("CONNECTION_FAILED");
    acquired.onError?.((error) => terminate(error, error.kind));
    if (terminal) throw failure;
    acquired.onFrame(publishFrame);
    if (terminal) throw failure;
  } catch (error) {
    const cause = failure ?? error;
    terminate(cause instanceof Error ? cause : new Error("CONNECTION_FAILED"));
    await releaseReservation(ticket);
    throw cause;
  }
  live = true;
  // After startup the caller owns graceful tail delivery through stop().
  deps.signal?.removeEventListener("abort", abortStartup);
  deps.handlers.onState("recording");

  return {
    captureId: ticket.captureId,
    stop() {
      if (terminal || stopping) return completion;
      stopping = true;
      finishTimer = setTimeout(() => terminate(new Error("FINISH_TIMEOUT"), "FINISH_TIMEOUT"), deps.finishTimeoutMs ?? (ticket.ticket.startsWith("local-asr-") ? 90_000 : 30_000));
      deps.handlers.onState("stopping");
      void stopCapture().then(() => {
        if (terminal) return;
        if (socket.readyState !== socket.OPEN) return connectionFailed();
        try { socket.send(JSON.stringify({ type: "stop" })); }
        catch { connectionFailed(); }
      }, (error: unknown) => {
        terminate(error instanceof Error ? error : new Error("capture-failed"), "capture-failed");
      });
      return completion;
    },
  };
}

/** Bound the caller's wait without discarding a late reservation or capture. */
function abortable<T>(promise: Promise<T>, signal?: AbortSignal, timeoutMs?: number): Promise<T> {
  if (!signal && timeoutMs === undefined) return promise;
  return new Promise<T>((resolve, reject) => {
    const timer = timeoutMs === undefined ? undefined : setTimeout(() => fail("START_TIMEOUT"), timeoutMs);
    const abort = () => fail("ASR_START_CANCELLED");
    function cleanup() {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
    }
    function fail(reason: string) {
      cleanup();
      reject(new Error(reason));
    }
    if (signal?.aborted) abort();
    else signal?.addEventListener("abort", abort, { once: true });
    promise.then((value) => { cleanup(); resolve(value); }, (error) => { cleanup(); reject(error); });
  });
}

function safeJson(text: string): unknown {
  try { return JSON.parse(text); } catch { return null; }
}
