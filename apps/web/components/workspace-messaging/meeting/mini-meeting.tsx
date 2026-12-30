"use client";

import * as React from "react";
import { GripVertical } from "lucide-react";
import type { HuddleParticipant } from "@/lib/workspace-messaging/meeting-api";
import type { CallState, MeetingCall } from "@/lib/workspace-messaging/meeting-call";
import { MeetingVideo } from "./meeting-video";
import "./mini-meeting.css";

type Position = { left: number; top: number };

export function MiniMeeting({ call, people, media, mirror, pin, viewing, children }: {
  call: MeetingCall;
  people: HuddleParticipant[];
  media: CallState["media"];
  mirror: boolean;
  pin?: string;
  viewing?: string;
  children: React.ReactNode;
}) {
  const dock = React.useRef<HTMLDivElement>(null);
  const drag = React.useRef<{ dx: number; dy: number }>();
  const [position, move] = React.useState<Position>();
  const place = React.useCallback((left: number, top: number) => {
    const el = dock.current;
    if (!el) return;
    move({
      left: Math.max(8, Math.min(left, window.innerWidth - el.offsetWidth - 8)),
      top: Math.max(8, Math.min(top, window.innerHeight - el.offsetHeight - 8)),
    });
  }, []);
  const moved = !!position;
  React.useEffect(() => {
    if (!moved) return;
    const clamp = () => {
      const rect = dock.current?.getBoundingClientRect();
      if (rect) place(rect.left, rect.top);
    };
    const observer = new ResizeObserver(clamp);
    observer.observe(dock.current!);
    window.addEventListener("resize", clamp);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", clamp);
    };
  }, [moved, place]);

  const streamFor = (id: string) => id === call.selfId ? media.local : media.remote.get(id);
  const cameras = people.filter((p) => p.cameraOn && streamFor(p.userId)?.getVideoTracks()[0]);
  const presenter = people.find((p) => p.userId === viewing) ?? people.find((p) => p.screenSharing);
  const screen = presenter?.userId === call.selfId ? media.localScreen : presenter && media.remoteScreens?.get(presenter.userId);
  const screenTrack = screen?.getVideoTracks()[0];
  const preview = cameras.find((p) => p.userId === pin) ?? cameras.find((p) => p.userId === presenter?.userId) ??
    cameras.find((p) => p.userId !== call.selfId) ?? cameras[0];
  return (
    <div ref={dock} className="mp-ui mt-mini" role="region" aria-label="进行中的会议"
      style={position && { ...position, transform: "none" }}>
      <button className="mt-grip" aria-label="移动会议浮窗" title="拖动或用方向键移动，回车复位"
        onPointerDown={(e) => {
          const bounds = dock.current!.getBoundingClientRect();
          drag.current = { dx: e.clientX - bounds.left, dy: e.clientY - bounds.top };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (drag.current) place(e.clientX - drag.current.dx, e.clientY - drag.current.dy);
        }}
        onLostPointerCapture={() => { drag.current = undefined; }}
        onKeyDown={(e) => {
          const rect = dock.current!.getBoundingClientRect();
          if (!e.key.startsWith("Arrow")) return;
          e.preventDefault();
          place(rect.left + (e.key === "ArrowLeft" ? -32 : e.key === "ArrowRight" ? 32 : 0),
            rect.top + (e.key === "ArrowUp" ? -32 : e.key === "ArrowDown" ? 32 : 0));
        }}
        onClick={(e) => { if (!e.detail) move(undefined); }}>
        <GripVertical size={16} />
      </button>
      {presenter && screenTrack && (
        <div className="mt-thumb" title={presenter.displayName + "的共享画面"}>
          <MeetingVideo media={call.media} userId={presenter.userId} track={screenTrack}
            mine={presenter.userId === call.selfId} share />
        </div>
      )}
      {preview && (
        <div className="mt-thumb" title={preview.displayName}>
          <MeetingVideo media={call.media} userId={preview.userId} track={streamFor(preview.userId)?.getVideoTracks()[0]}
            mine={preview.userId === call.selfId} mirror={mirror} share={false} />
        </div>
      )}
      {children}
    </div>
  );
}
