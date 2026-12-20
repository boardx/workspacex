import React, { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Download, Mic, Pause, Play, Square, X } from "lucide-react";

import type { Sound } from "./live-data";
type Props = {
  person: string;
  saved?: Sound;
  onCanStamp: (can: boolean) => void;
  url?: string;
  temporary?: boolean;
  onReady: (file: Sound, blob: Blob) => Promise<void>;
  disabled: boolean;
  onBusy: (busy: boolean) => void;
  onTime: (seconds: number) => void;
};
type Status = "idle" | "requesting" | "recording" | "paused" | "stopping" | "ready";
type Take = {
  stream?: MediaStream;
  recorder?: MediaRecorder;
  context?: AudioContext;
  meter?: AnalyserNode;
  tick?: number;
  start: number | null;
  elapsed: number;
  chunks: Blob[];
  error?: string;
};
const titles: Record<Status, string> = {
  idle: "独立录音",
  requesting: "等待麦克风授权",
  recording: "正在录音",
  paused: "录音已暂停",
  stopping: "正在结束录音",
  ready: "录音已结束",
};
function release(take: Take) {
  window.clearInterval(take.tick);
  take.stream?.getTracks().forEach((track) => track.stop());
  if (take.context && take.context.state !== "closed") void take.context.close().catch(() => {});
  take.context = undefined;
}
function clock(total: number) {
  const fields = [Math.floor(total / 60) % 60, total % 60];
  if (total >= 3600) fields.unshift(Math.floor(total / 3600));
  return fields.map((v) => String(v).padStart(2, "0")).join(":");
}
function micMessage(e: unknown) {
  switch (e instanceof Error ? e.name : "") {
    case "NotAllowedError":
    case "SecurityError":
      return "无法使用麦克风。请在浏览器中允许录音后重试，或手动填写回答。";
    case "NotFoundError":
      return "未检测到麦克风。请连接设备后重试，或手动填写回答。";
    case "AbortError":
    case "NotReadableError":
      return "麦克风连接中断或正被占用。请检查设备，或手动填写回答。";
    default:
      return "当前浏览器无法开始录音。请改用支持录音的浏览器，或手动填写回答。";
  }
}

export function Recorder({
  disabled,
  onBusy,
  onTime,
  person,
  saved: file,
  url,
  temporary,
  onCanStamp,
  onReady,
}: Props) {
  const [status, setStatus] = useState<Status>(file ? "ready" : "idle");
  const [time, setTime] = useState(file?.duration ?? 0);
  const [error, setError] = useState("");
  const [device, setDevice] = useState("");
  const [meterReady, setMeterReady] = useState(false);
  const session = useRef<Take | null>(null);
  const level = useRef<HTMLDivElement>(null);
  const callbacks = useRef({ onBusy, onTime, onReady });
  callbacks.current = { onBusy, onTime, onReady };

  function update(take: Take, freeze = false) {
    const elapsed = take.elapsed + (take.start === null ? 0 : performance.now() - take.start);
    if (freeze) {
      take.elapsed = elapsed;
      take.start = null;
      if (level.current) level.current.style.width = "0%";
    }
    const seconds = Math.floor(elapsed / 1000);
    setTime(seconds);
    callbacks.current.onTime(seconds);
  }
  function finish(take: Take, message?: string) {
    if (session.current !== take) return;
    session.current = null;
    update(take, true);
    release(take);
    const chunks = take.chunks;
    let warning = message ?? take.error;
    if (chunks.length) {
      const type = chunks[0]?.type || take.recorder?.mimeType || "audio/webm";
      const ext = type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : "webm";
      const recording = new Blob(chunks, { type });
      const audio = {
        bytes: recording.size,
        id: crypto.randomUUID(),
        name: "访谈录音-" + person.replace(/[^\p{L}\p{N}_-]/gu, "_") + "-" + Date.now() + "." + ext,
        duration: Math.floor(take.elapsed / 1000),
      };
      setStatus("stopping");
      setError(warning || "");
      void callbacks.current
        .onReady(audio, recording)
        .then(() => {
          setStatus("ready");
        })
        .catch(() => {
          setStatus("idle");
          setError("无法保存录音。请检查浏览器的可用存储空间，或手动记录本题。");
        })
        .finally(() => callbacks.current.onBusy(false));
      return;
    } else {
      setStatus("idle");
      if (take.recorder && !warning) warning = "没有收到可播放的声音片段。请重新录音，或手动填写回答。";
    }
    setError(warning || "");
    callbacks.current.onBusy(false);
  }
  function stop() {
    const take = session.current;
    if (!take) return;
    // Cancelling a permission prompt invalidates even a late grant.
    if (!take.recorder) {
      finish(take);
      return;
    }
    if (take.recorder.state === "inactive") return;
    update(take, true);
    setStatus("stopping");
    // The final dataavailable event precedes onstop, even for a paused take.
    take.recorder.stop();
    release(take);
  }
  function toggle() {
    const take = session.current;
    if (!take || !take.recorder || take.recorder.state === "inactive") return;
    if (take.recorder.state === "recording") {
      take.recorder.pause();
      take.stream?.getAudioTracks().forEach((track) => {
        track.enabled = false;
      });
      update(take, true);
      setStatus("paused");
    } else if (!disabled) {
      take.stream?.getAudioTracks().forEach((track) => {
        track.enabled = true;
      });
      take.recorder.resume();
      take.start = performance.now();
      setStatus("recording");
    }
  }
  async function begin() {
    if (disabled || session.current || file || status !== "idle") return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError(micMessage(null));
      return;
    }
    const take: Take = { start: null, elapsed: 0, chunks: [] };
    session.current = take;
    setError("");
    setMeterReady(false);
    setStatus("requesting");
    callbacks.current.onBusy(true);
    update(take);
    try {
      take.stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: false,
      });
      if (session.current !== take) {
        release(take);
        return;
      }
      setDevice(take.stream.getAudioTracks()[0]?.label || "默认麦克风");
      const recorder = new MediaRecorder(take.stream);
      take.recorder = recorder;
      recorder.ondataavailable = (e) => {
        if (session.current === take && e.data.size) take.chunks.push(e.data);
      };
      recorder.onstop = () => finish(take);
      recorder.onerror = () => {
        if (session.current !== take) return;
        take.error = "录音异常中断，请核对已录内容并手动补充回答。";
        stop();
      };
      take.stream.getAudioTracks().forEach((track) => {
        track.onended = () => {
          if (session.current !== take) return;
          take.error = "麦克风连接已断开，请核对已录内容并手动补充回答。";
          stop();
        };
      });
      // The analyser does not route interview audio to the speakers.
      const samples = new Uint8Array(1024);
      try {
        const context = new AudioContext();
        take.context = context;
        const meter = context.createAnalyser();
        meter.fftSize = samples.length;
        context.createMediaStreamSource(take.stream).connect(meter);
        take.meter = meter;
        void context.resume().catch(() => {});
      } catch {
        /* Meter support is optional. The recorder owns the raw stream. */
      }
      recorder.start(1000);
      setStatus("recording");
      take.start = performance.now();
      let last = 0;
      take.tick = window.setInterval(() => {
        if (take.start === null || session.current !== take) return;
        const now = performance.now();
        if (now - last >= 220) {
          update(take);
          last = now;
        }
        const available = take.context?.state === "running";
        setMeterReady(available);
        if (!take.meter || !available || !level.current) return;
        take.meter.getByteTimeDomainData(samples);
        let power = 0;
        for (const s of samples) power += ((s - 128) / 128) ** 2;
        const rms = Math.sqrt(power / samples.length);
        level.current.style.width = Math.min(100, Math.round(rms * 420)) + "%";
      }, 80);
    } catch (e) {
      finish(take, micMessage(e));
    }
  }
  useEffect(
    () => () => {
      const take = session.current;
      session.current = null;
      if (take) {
        if (take.recorder && take.recorder.state !== "inactive") take.recorder.stop();
        release(take);
        callbacks.current.onBusy(false);
      }
    },
    [],
  );

  const recording = status === "recording";
  const paused = status === "paused";
  useEffect(() => {
    onCanStamp(recording || paused);
    return () => onCanStamp(false);
  }, [recording, paused, onCanStamp]);
  const player = useRef<HTMLAudioElement>(null);
  const pauseButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!recording && !paused) return;
    const previous = document.title;
    const title = (paused ? "录音暂停" : "录音中") + " · " + person + " · " + previous;
    document.title = title;
    const onKey = (event: KeyboardEvent) => {
      if (
        !event.repeat &&
        event.altKey &&
        event.shiftKey &&
        event.code === "KeyP" &&
        !event.ctrlKey &&
        !event.metaKey
      ) {
        event.preventDefault();
        pauseButton.current?.click();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      if (document.title === title) document.title = previous;
    };
  }, [recording, paused, person]);
  const hint = disabled
    ? file
      ? "已撤回授权。回放和下载已停用。"
      : "请先确认 " + person + " 已同意录音。"
    : paused
      ? "已停止收音和计时，请继续录音后再提问。"
      : recording
        ? "正在录制 " + person + "，结束录音后可换人。" + (meterReady ? "" : "电平暂不可用。")
        : status === "requesting"
          ? "请在浏览器中允许访问麦克风。"
          : status === "stopping"
            ? "正在保存录音，暂时不能切换受访者。"
            : temporary
              ? "当前录音无法持久保存，离开页面前请立即下载。"
              : file
                ? url
                  ? "录音仅保存在此浏览器，建议下载备份。"
                  : "录音在当前浏览器不可用，请在录制设备上查看。"
                : "每位受访者仅录制一份，录音保存在当前浏览器，不上传。";
  return (
    <section className={"rec-box rec-" + status} data-testid="recorder" aria-label={person + "的访谈录音"}>
      <div className="rec-strip">
        <div className="rec-info">
          <span className="rec-mic">
            <Mic aria-hidden="true" />
          </span>
          <div>
            <div className="rec-title">
              <strong role="status">
                {person} · {titles[status]}
              </strong>
              <span className="rec-clock" data-testid="rec-time" role="timer">
                {clock(time)}
              </span>
            </div>
            <small>{hint}</small>
            {(paused || recording) && device && (
              <small className="device" title={device} data-testid="device">
                输入 · {device}
              </small>
            )}
            {file && !disabled && (
              <small data-testid="audio-size">
                {file.bytes > 1048576
                  ? (file.bytes / 1048576).toFixed(1) + " MB"
                  : Math.ceil(file.bytes / 1024) + " KB"}
              </small>
            )}
          </div>
        </div>
        {!file && (
          <div className="rec-meter" aria-hidden="true">
            <div data-testid="rec-level" ref={level} />
          </div>
        )}
        <div className="rec-actions">
          {status === "idle" && (
            <Button
              type="button"
              data-testid="rec-start"
              className="btn black"
              onClick={begin}
              disabled={disabled}
            >
              <Mic />
              开始录音
            </Button>
          )}
          {status === "requesting" && (
            <Button type="button" data-testid="rec-cancel" className="btn thin" onClick={stop}>
              <X />
              取消
            </Button>
          )}
          {(recording || paused) && (
            <>
              <Button
                type="button"
                ref={pauseButton}
                aria-keyshortcuts="Alt+Shift+P"
                title="Alt + Shift + P"
                aria-label={(paused ? "继续" : "暂停") + "录音 · " + person}
                data-testid={paused ? "rec-resume" : "rec-pause"}
                className="btn thin"
                onClick={toggle}
                disabled={disabled}
              >
                {paused ? (
                  <>
                    <Play />
                    继续
                  </>
                ) : (
                  <>
                    <Pause />
                    暂停
                  </>
                )}
              </Button>
              <Button type="button" data-testid="rec-stop" className="btn black" onClick={stop}>
                <Square />
                结束录音
              </Button>
            </>
          )}
          {file && url && !disabled && (
            <a
              aria-label={person + " 下载录音"}
              className="btn thin rec-download"
              data-testid="rec-download"
              href={url}
              download={file.name}
            >
              <Download />
              下载录音
            </a>
          )}
        </div>
      </div>
      {file && url && !disabled && (
        <>
          <audio
            ref={player}
            controls
            preload="metadata"
            data-testid="rec-player"
            aria-label={person + " · 试听本地录音"}
            src={url}
          />
          <div className="row wrap">
            <Button
              type="button"
              className="btn text"
              onClick={() => {
                const a = player.current;
                if (a) a.currentTime = Math.max(0, a.currentTime - 5);
              }}
            >
              回退 5 秒
            </Button>
            <label className="fine muted">
              校听速度{" "}
              <select
                aria-label="校听速度"
                className="v8select"
                defaultValue="1"
                onChange={(event) => {
                  if (player.current) player.current.playbackRate = Number(event.target.value);
                }}
              >
                {[0.5, 0.75, 1, 1.25, 1.5, 2].map((rate) => (
                  <option key={rate} value={rate}>
                    {rate}×
                  </option>
                ))}
              </select>
            </label>
          </div>
        </>
      )}
      {error && (
        <p role="alert" data-testid="rec-error">
          {error}{" "}
          <Button
            type="button"
            className="btn text"
            data-testid="manual-mode"
            onClick={(e) =>
              e.currentTarget
                .closest("main")
                ?.querySelector<HTMLTextAreaElement>(".lv-notes textarea")
                ?.focus()
            }
          >
            手动记录本题
          </Button>
        </p>
      )}
    </section>
  );
}
