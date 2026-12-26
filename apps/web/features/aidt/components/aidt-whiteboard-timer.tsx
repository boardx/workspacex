"use client";

import { useEffect, useRef, useState } from "react";
import { Timer } from "lucide-react";
import { AidtRecordingControl } from "./aidt-recording-control";
import { openAudioInput } from "@/lib/live-recording";
import { useAudioInputDevices } from "@/lib/use-audio-input-devices";
import { useAidtCardTimer } from "./aidt-card-timer";

const minutesByStep = [5, 5, 6, 8, 10, 6];

type MicState = "off" | "opening" | "recording" | "failed";
type Capture = { controller: AbortController; recorder?: MediaRecorder };

function stopCapture(capture: Capture | null) {
  capture?.controller.abort();
  const recorder = capture?.recorder;
  if (recorder && recorder.state !== "inactive") recorder.stop();
}

function downloadRecording(stage: number, mimeType: string, chunks: BlobPart[]) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob(chunks, { type: mimeType }));
  link.download = "第" + stage + "步-小组讨论." + (mimeType.includes("mp4") ? "m4a" : "webm");
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}

export function AidtWhiteboardTimer(props: Parameters<typeof useAidtCardTimer>[0]) {
  const clock = useAidtCardTimer(props);
  const active = clock.seconds > 0;
  const minutes = minutesByStep[props.stageId - 1] ?? 5;
  // The shared timer has no recorder ownership field. Only our own successful Start opts this tab in.
  const [localTimer, setLocalTimer] = useState(false);
  const [mic, setMic] = useState<MicState>("off");
  const [notice, setNotice] = useState("");
  const capture = useRef<Capture | null>(null);
  const mounted = useRef(false);
  const canRecord = clock.canControl && (!active || localTimer);
  const devices = useAudioInputDevices({ enabled: canRecord });
  const capturing = mic === "opening" || mic === "recording";

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      stopCapture(capture.current);
    };
  }, []);

  function stopRecording() {
    setMic("off");
    setNotice("");
    stopCapture(capture.current);
  }

  useEffect(() => {
    // A transient poll failure disables timer commands but must not interrupt a local download.
    if (!active) setLocalTimer(false);
    if (!active || (!clock.canControl && !clock.readFailed)) stopRecording();
  }, [active, clock.canControl, clock.readFailed]);

  async function record() {
    if (capture.current && !capture.current.controller.signal.aborted) return;
    const run: Capture = { controller: new AbortController() };
    const { signal } = run.controller;
    capture.current = run;
    setMic("opening");
    setNotice("正在请求麦克风权限…");
    const fail = () => {
      if (signal.aborted || capture.current !== run) return;
      capture.current = null;
      stopCapture(run);
      setMic("failed");
      setNotice("麦克风不可用，请检查权限或切换设备后重试。");
    };
    try {
      const stream = await openAudioInput(constraints => navigator.mediaDevices.getUserMedia(constraints),
        devices.selectedDeviceId ?? undefined, { signal });
      try {
        if (signal.aborted) return;
        devices.refresh();
        const recorder = new MediaRecorder(stream);
        const chunks: BlobPart[] = [];
        recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
        recorder.onerror = fail;
        recorder.onstop = () => {
          stream.getTracks().forEach(track => track.stop());
          if (chunks.length) downloadRecording(props.stageId, recorder.mimeType, chunks);
          if (!mounted.current || capture.current !== run) return;
          if (!signal.aborted) return fail();
          capture.current = null;
          if (chunks.length) setNotice("本次录音已下载。");
        };
        recorder.start(1000);
        run.recorder = recorder;
        setMic("recording");
        setNotice("正在录音");
      } finally {
        if (!run.recorder) stream.getTracks().forEach(track => track.stop());
      }
    } catch { fail(); }
  }

  async function toggleTimer() {
    if (active) {
      await clock.send({ action: "close" });
    } else if (await clock.send({ action: "start", durationMs: minutes * 60000 }) && mounted.current) {
      setLocalTimer(true);
      void record();
    }
  }

  const startLabel = "开始 " + minutes + " 分钟计时 + 自动录音";
  const action = mic === "opening" ? "取消录音" : mic === "recording" ? "停止录音" : mic === "failed" ? "重试录音" : "开始录音";
  return <div className="mr-2 inline-flex flex-wrap items-center gap-1">
    {active ? <button type="button" disabled={!clock.canControl || clock.busy}
      className="inline-flex h-8 items-center gap-1 rounded-pill border border-border px-3 text-13 font-medium disabled:bg-disabled disabled:text-disabled-foreground"
      onClick={() => void toggleTimer()}>
      <Timer className="size-4" aria-hidden />结束计时 · {clock.time}
    </button> : <AidtRecordingControl mic={devices} name={startLabel} label={startLabel} prefix="aidt-whiteboard" side="down"
      disabled={!clock.canControl || clock.busy} onClick={() => void toggleTimer()} />}
    {active && (capturing || canRecord) && <AidtRecordingControl mic={devices} prefix="aidt-whiteboard" side="down"
      name={action} label={action} disabled={clock.busy && !capturing} recording={mic === "recording"} pending={mic === "opening"}
      onClick={() => capturing ? stopRecording() : void record()} />}
    {(notice || clock.error) && <span role="status">{clock.error || notice}</span>}
  </div>;
}
