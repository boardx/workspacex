export type RealtimeAsrFlowState = "normal" | "slow";

const PCM16_MONO_BYTES_PER_SECOND = 32_000;
export const BROWSER_SLOW_BACKLOG_MS = 400;
export const BROWSER_RECOVERY_BACKLOG_MS = 200;
export const BROWSER_TERMINAL_BACKLOG_MS = 1_000;

export function pcm16MonoQueuedMs(bytes: number): number {
  return Math.round(bytes * 1_000 / PCM16_MONO_BYTES_PER_SECOND);
}

export function browserAudioFlowState(
  previous: RealtimeAsrFlowState,
  bufferedBytes: number,
): { readonly state: RealtimeAsrFlowState; readonly queuedMs: number } {
  const queuedMs = pcm16MonoQueuedMs(bufferedBytes);
  if (previous === "normal" && queuedMs >= BROWSER_SLOW_BACKLOG_MS) return { state: "slow", queuedMs };
  if (previous === "slow" && queuedMs <= BROWSER_RECOVERY_BACKLOG_MS) return { state: "normal", queuedMs };
  return { state: previous, queuedMs };
}

export function combinedFlowState(
  browser: RealtimeAsrFlowState,
  upstream: RealtimeAsrFlowState,
): RealtimeAsrFlowState {
  return browser === "slow" || upstream === "slow" ? "slow" : "normal";
}

export const MAX_RECONNECT_ATTEMPTS = 6;
const RECONNECT_BASE_MS = 500;
const RECONNECT_CAP_MS = 8_000;

/** Bounded exponential reconnect backoff; returns null once the retry budget is exhausted. */
export function computeReconnectBackoffMs(
  attempt: number,
  maxAttempts = MAX_RECONNECT_ATTEMPTS,
): number | null {
  if (!Number.isInteger(attempt) || attempt < 0 || attempt >= maxAttempts) return null;
  return Math.min(RECONNECT_CAP_MS, RECONNECT_BASE_MS * Math.pow(2, attempt));
}

export interface BackpressureObservation {
  readonly state: RealtimeAsrFlowState;
  readonly queuedMs: number;
  readonly terminal: boolean;
}

export interface BackpressureSummary {
  readonly currentState: RealtimeAsrFlowState;
  readonly peakQueuedMs: number;
  readonly slowTransitions: number;
  readonly terminalReached: boolean;
}

/** Tracks browser-to-gateway PCM backlog transitions and enforces the 1s AUDIO_BACKPRESSURE ceiling. */
export function createAudioBackpressureTracker() {
  let state: RealtimeAsrFlowState = "normal";
  let peakQueuedMs = 0;
  let slowTransitions = 0;
  let terminalReached = false;
  return {
    observe(bufferedBytes: number, nextFrameBytes = 0): BackpressureObservation {
      const next = browserAudioFlowState(state, bufferedBytes);
      if (state === "normal" && next.state === "slow") slowTransitions++;
      state = next.state;
      if (next.queuedMs > peakQueuedMs) peakQueuedMs = next.queuedMs;
      // Queue display rounds to milliseconds. Admission uses exact bytes, including
      // the pending frame, so the last valid partial frame still fits at the limit.
      const limit = PCM16_MONO_BYTES_PER_SECOND * BROWSER_TERMINAL_BACKLOG_MS / 1_000;
      const terminal = bufferedBytes >= limit || bufferedBytes + nextFrameBytes > limit;
      if (terminal) terminalReached = true;
      return { state, queuedMs: next.queuedMs, terminal };
    },
    summary(): BackpressureSummary {
      return { currentState: state, peakQueuedMs, slowTransitions, terminalReached };
    },
  };
}

/** Format recording duration as MM:SS or HH:MM:SS for tabular live clocks. */
export function formatRecordingElapsed(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSec / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return hours > 0 ? `${pad(hours)}:${pad(minutes)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`;
}
