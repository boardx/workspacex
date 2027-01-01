"use client";

import * as React from "react";
import type { AvatarMotion } from "@/lib/workspace-messaging/avatarx/motion";
import type { MeetingCamera } from "@/lib/workspace-messaging/meeting-camera";
import { attachCapture } from "@/lib/workspace-messaging/avatarx/capture";
import { initials } from "./common";
import "./avatar.css";

export function useFaceCapture(motion?: AvatarMotion, camera?: MeetingCamera) {
  const track = motion && camera?.snapshot().source;
  const [status, setStatus] = React.useState("");
  React.useEffect(() => {
    if (!track || !motion || !camera) return;
    return attachCapture(camera, track, { motion, report: setStatus });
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
