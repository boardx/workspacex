"use client";

import { useEffect, useRef, useState } from "react";
import { useAidtCardTimer } from "./aidt-card-timer";

const minutesByStep = [5, 5, 6, 8, 10, 6];

export function AidtWhiteboardTimer(props: Parameters<typeof useAidtCardTimer>[0]) {
  const clock = useAidtCardTimer(props);
  const recorder = useRef<MediaRecorder | null>(null);
  const mounted = useRef(false);
  const pending = useRef(false);
  const [notice, setNotice] = useState("");
  const minutes = minutesByStep[props.stageId - 1] ?? 5;
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (recorder.current?.state === "recording") recorder.current.stop();
    };
  }, []);
  useEffect(() => {
    // Check again when microphone permission arrives after the shared timer has closed.
    if (clock.seconds === 0 && recorder.current?.state === "recording") recorder.current.stop();
  }, [clock.seconds, notice]);

  async function start() {
    if (pending.current || recorder.current) return;
    pending.current = true;
    try {
      if (!await clock.send({ action: "start", durationMs: minutes * 60000 }) || !mounted.current) return;
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      try {
        if (!mounted.current) return;
        const input = new MediaRecorder(stream);
        const chunks: BlobPart[] = [];
        input.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
        input.onstop = () => {
          stream.getTracks().forEach(track => track.stop());
          recorder.current = null;
          if (!chunks.length) return;
          const link = document.createElement("a");
          link.href = URL.createObjectURL(new Blob(chunks, {type: input.mimeType}));
          link.download = "第" + props.stageId + "步-小组讨论." + (input.mimeType.includes("mp4") ? "m4a" : "webm");
          link.click();
          setTimeout(() => URL.revokeObjectURL(link.href), 60000);
          if (mounted.current) setNotice("本次录音已下载。");
        };
        input.start(1000);
        recorder.current = input;
        setNotice("正在录音");
      } finally {
        if (!recorder.current) stream.getTracks().forEach(track => track.stop());
      }
    } catch { if (mounted.current) setNotice("麦克风不可用，可继续计时并手动记录。"); }
    finally { pending.current = false; }
  }
  const active = clock.seconds > 0;
  return <><button type="button" disabled={!clock.canControl || clock.busy} className="mr-2 rounded-lg bg-destructive px-3 py-2 text-13 font-semibold text-white" onClick={() => {
    if (!active) void start();
    else void clock.send({action:"close"}).then(ok => { if (ok && recorder.current?.state === "recording") recorder.current.stop(); });
  }}>{active ? "结束计时 · " + clock.time : "⏱ 开始 " + minutes + " 分钟计时 + 自动录音"}</button>{(notice || clock.error) && <span role="status">{clock.error || notice} </span>}</>;
}
