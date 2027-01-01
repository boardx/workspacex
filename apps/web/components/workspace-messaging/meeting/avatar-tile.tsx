"use client";

import * as React from "react";
import type { AvatarMotion } from "@/lib/workspace-messaging/avatarx/motion";
import type { MeetingCamera } from "@/lib/workspace-messaging/meeting-camera";
import { initials } from "./common";
import "./avatar.css";

export function useFaceCapture(motion?: AvatarMotion, camera?: MeetingCamera) {
  const track = motion && camera?.snapshot().source;
  const [status, setStatus] = React.useState("");
  React.useEffect(() => {
    if (!track || !motion || !camera) return;
    let worker: Worker | undefined;
    let timer: number | undefined;
    let disposed = false;
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    const shutdown = () => {
      disposed = true;
      clearTimeout(timer);
      worker?.terminate();
      video.pause();
      video.srcObject = null;
      motion.publish();
    };
    const fail = () => {
      if (disposed) return;
      shutdown();
      camera.failTracking(track);
    };
    let last = 0;
    const capture = async () => {
      if (disposed || !worker || track.readyState !== "live") return;
      if (document.hidden || track.muted || !track.enabled || video.readyState < 2) {
        timer = window.setTimeout(capture, 250);
        return;
      }
      try {
        last = performance.now();
        const frame = await createImageBitmap(video);
        if (disposed || track.readyState !== "live") return frame.close();
        worker.postMessage({ frame, sequence: motion.nextSequence() }, [frame]);
        timer = window.setTimeout(fail, 8000);
      } catch { fail(); }
    };
    setStatus("正在加载本机动捕…");
    try {
      worker = new Worker("/meeting-background/face.js");
      worker.onerror = fail;
      worker.onmessage = ({ data }) => {
        if (disposed || track.readyState !== "live") return;
        clearTimeout(timer);
        if (data === "unavailable") return fail();
        if (data === "ready") return void capture();
        if (data instanceof ArrayBuffer && !document.hidden && track.enabled && !track.muted) {
          motion.publish(data);
          setStatus("本机动捕中");
        } else {
          motion.publish();
          setStatus("未检测到面部，使用语音驱动");
        }
        // One in flight. A slow inference never creates a backlog.
        timer = window.setTimeout(capture, Math.max(0, 1000 / 15 - (performance.now() - last)));
      };
      video.srcObject = new MediaStream([track]);
      timer = window.setTimeout(fail, 30000);
      void video.play().catch(fail);
    } catch { fail(); }
    return shutdown;
  }, [track, motion, camera]);
  return track ? status : "";
}

export function AvatarTile({ motion, id, name, speaking, preview }: {
  motion: AvatarMotion; id: string; name: string; speaking?: boolean; preview?: boolean;
}) {
  const canvas = React.useRef<HTMLCanvasElement>(null);
  const voice = React.useRef(speaking);
  const drag = React.useRef<{ x: number; start: number }>();
  const rotate = (turn: number) => {
    if (canvas.current) canvas.current.dataset.turn = String(Math.min(1, Math.max(-1, turn)));
  };
  const [failed, setFailed] = React.useState(false);
  React.useEffect(() => { voice.current = speaking; }, [speaking]);
  React.useEffect(() => {
    const element = canvas.current;
    if (!element || failed) return;
    let cancelled = false;
    let detach: (() => void) | undefined;
    const fallback = () => { if (!cancelled) setFailed(true); };
    void import("@/lib/workspace-messaging/avatarx/renderer").then(({ mountPortrait }) => {
      if (!cancelled) detach = mountPortrait({
        canvas: element, motion, id, speaking: () => !!voice.current, failed: fallback,
      });
    }).catch(fallback);
    return () => { cancelled = true; detach?.(); };
  }, [id, motion, failed]);
  return (
    <div className="ax-portrait" data-testid="avatar-portrait">
      {failed ? <div className="ax-unavailable">
        <span className="mp-initial">{initials(name)}</span>
        <span role="status">形象加载失败，仍可语音参会</span>
        {preview && <button type="button" onClick={() => setFailed(false)}>重新加载形象</button>}
      </div> : (
        <canvas ref={canvas} role="img" tabIndex={preview ? 0 : undefined}
          aria-label={name + " 的数字人" + (preview ? "，左右方向键旋转，Home 复位" : "")}
          onPointerDown={(event) => {
            if (!preview || !event.isPrimary || event.button !== 0) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            drag.current = { x: event.clientX, start: Number(event.currentTarget.dataset.turn ?? 0) };
          }}
          onPointerMove={(event) => {
            if (drag.current && event.currentTarget.hasPointerCapture(event.pointerId))
              rotate(drag.current.start + (event.clientX - drag.current.x) / 110);
          }}
          onLostPointerCapture={() => { drag.current = undefined; }}
          onKeyDown={(event) => {
            if (!preview || !["ArrowLeft", "ArrowRight", "Home"].includes(event.key)) return;
            event.preventDefault();
            const data = event.currentTarget.dataset;
            const turn = Number(data.turn ?? 0) + (event.key === "ArrowLeft" ? -0.2 : 0.2);
            rotate(event.key === "Home" ? 0 : turn);
          }} />
      )}
      {preview && !failed && <div className="ax-angle">
        <span>拖动转向</span>
        <button type="button" onClick={() => rotate(0)}>回正</button>
      </div>}
    </div>
  );
}
