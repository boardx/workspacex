"use client";

import { useEffect, useRef, useReducer, type RefObject } from "react";
import { useChatDictation } from "@/lib/use-chat-dictation";

interface Recording {
  port: MessagePort;
  started: boolean;
  stopping: boolean;
  committed: string;
  muted: boolean;
}

function close(recording: Recording, error?: string) {
  recording.port.postMessage(error ? { type: "error", error } : { type: "finished" });
  recording.port.close();
}

/** Only the host has credentials. Studio receives text and levels, never tokens or audio. */
export function AidtDictationBridge({ frame, sessionToken, locale }: {
  frame: RefObject<HTMLIFrameElement | null>;
  sessionToken: string;
  locale: string;
}) {
  const active = useRef<Recording | null>(null);
  const dictation = useChatDictation({
    sessionToken, locale, muted: () => !!active.current?.muted,
    preservePartialOnError: false,
    getBaseText: () => "", onTranscript: () => {},
  });
  const current = useRef(dictation);
  current.current = dictation;
  const { speech } = dictation;
  // Re-check even when two consecutive attempts yield the same synchronous failure.
  const [attempt, started] = useReducer((n: number) => n + 1, 0);

  useEffect(() => {
    const receive = (event: MessageEvent) => {
      const studio = frame.current?.contentWindow;
      if (!studio || event.source !== studio || event.origin !== window.location.origin ||
        event.data?.type !== "wsx:aidt-dictation") return;
      const { speech, micDevices } = current.current;
      const { action, deviceId } = event.data;
      if (action === "select") {
        if (!deviceId || micDevices.devices.some(d => d.deviceId === deviceId)) {
          micDevices.select(deviceId || null);
        }
        return;
      }
      const port = event.ports[0];
      if (!port) return;
      if (action === "devices") {
        port.postMessage({ devices: micDevices.devices, selected: micDevices.selectedDeviceId });
        port.close();
        return;
      }
      if (action !== "start") { port.close(); return; }
      if (active.current || speech.stopping) {
        port.postMessage({ type: "busy" });
        port.close();
        return;
      }
      const recording: Recording = { port, muted: event.data.muted === true, started: false, stopping: false, committed: "" };
      active.current = recording;
      port.onmessage = ({ data }) => {
        if (active.current !== recording) return;
        if (typeof data?.muted === "boolean") recording.muted = data.muted;
        if (data === "cancel") {
          active.current = null;
          current.current.speech.cancel();
          port.close();
        } else if (data === "stop" && !recording.stopping) {
          recording.stopping = true;
          current.current.speech.stop();
          // Stop during startup may return to idle in the same React batch.
          if (!recording.started) { active.current = null; close(recording); }
        }
      };
      port.postMessage({ type: "connecting" });
      started();
      speech.start();
    };
    const reset = () => {
      if (!active.current) return;
      close(active.current, locale === "en" ? "Workshop closed" : "工作坊已关闭");
      active.current = null;
      current.current.speech.cancel();
    };
    const element = frame.current;
    window.addEventListener("message", receive);
    element?.addEventListener("load", reset);
    return () => {
      window.removeEventListener("message", receive);
      element?.removeEventListener("load", reset);
      reset();
    };
  }, [frame, sessionToken, locale]);

  useEffect(() => {
    const r = active.current;
    if (!r) return;
    if (speech.status === "connecting") {
      r.port.postMessage({ type: "connecting", reconnecting: speech.reconnecting });
      return;
    }
    if (speech.listening) r.started = true;
    if (r.started) {
      const { committedText, partialText, level } = speech;
      // The Chat hook can remove weak punctuation at a turn boundary.
      const prefix = committedText.startsWith(r.committed) ? r.committed : r.committed.replace(/[。、，,.]+$/, "");
      const addition = committedText.slice(prefix.length).trim();
      r.committed = committedText;
      r.port.postMessage({ type: "update", addition, partialText, level });
    }
    if (["denied", "unsupported", "error"].includes(speech.status) || (speech.status === "idle" && speech.error)) {
      close(r, speech.error || (locale === "en" ? "Recording failed" : "录音失败"));
      active.current = null;
    } else if (speech.status === "idle" && (r.started || r.stopping)) {
      // Even a successful reconnect cannot recover audio lost during the outage.
      // Return the confirmed turns above, but require review before Studio acts on them.
      close(r, speech.connectionInterrupted
        ? locale === "en" ? "Voice connection interrupted. Check the transcript before submitting."
          : "语音连接曾中断，转写可能不完整，请核对后再提交。"
        : undefined);
      active.current = null;
    }
  }, [attempt, speech.status, speech.listening, speech.reconnecting, speech.connectionInterrupted, speech.error, speech.committedText, speech.partialText, speech.level, locale]);
  return null;
}
