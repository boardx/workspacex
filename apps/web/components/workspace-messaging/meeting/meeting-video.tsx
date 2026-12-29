"use client";

import * as React from "react";
import type { MeetingMedia } from "@/lib/workspace-messaging/meeting-media";

// A connected RTCPeerConnection and even a live track can precede the first
// decoded frame. Keep the placeholder until the element has playable video.
export function MeetingVideo({
  track,
  userId,
  mine,
  mirror = true,
  share,
  media,
}: {
  track?: MediaStreamTrack;
  userId: string;
  mine: boolean;
  mirror?: boolean;
  share: boolean;
  media: MeetingMedia;
}) {
  const ref = React.useRef<HTMLVideoElement>(null);
  const [phase, setPhase] = React.useState<"waiting" | "playing" | "stalled">("waiting");
  const [attempt, retry] = React.useReducer((n: number) => n + 1, 0);
  const recovered = React.useRef(false);

  React.useEffect(() => {
    if (!track) {
      setPhase("waiting");
      if (mine) return;
      const refresh = window.setTimeout(() => media.requestVideoState(userId), 3000);
      const timeout = window.setTimeout(() => setPhase("stalled"), 8000);
      return () => {
        window.clearTimeout(refresh);
        window.clearTimeout(timeout);
      };
    }
    const video = ref.current!;
    let timer: number | undefined;
    let rebound = false;
    let disposed = false;
    const playable = () =>
      !track.muted && track.readyState === "live" && !video.paused &&
      video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && video.videoWidth > 0;
    const ready = () => {
      if (!playable()) return;
      window.clearTimeout(timer);
      timer = undefined;
      recovered.current = false;
      rebound = false;
      setPhase("playing");
    };
    const play = () => {
      if (disposed || document.hidden) return;
      void video.play().catch((error) => {
        if (!disposed && error.name === "NotAllowedError") {
          window.clearTimeout(timer);
          timer = undefined;
          setPhase("stalled");
        }
      });
    };
    const check = () => {
      timer = undefined;
      if (disposed || document.hidden) return;
      if (playable()) return ready();
      if (!rebound) {
        // Repair a stalled element first, without touching the call or its audio.
        rebound = true;
        video.srcObject = new MediaStream([track]);
        play();
        timer = window.setTimeout(check, 5000);
      } else if (!mine && !recovered.current) {
        recovered.current = true;
        media.reconnectVideo(userId, track);
      } else {
        setPhase("stalled");
      }
    };
    const watch = () => {
      if (disposed || document.hidden) return;
      if (playable()) return ready();
      setPhase("waiting");
      if (timer === undefined) timer = window.setTimeout(check, 3000);
      if (video.paused) play();
    };
    // Audio has its own player. Changing the microphone must not reset video.
    video.muted = true;
    video.srcObject = new MediaStream([track]);
    video.addEventListener("playing", ready);
    video.addEventListener("resize", ready);
    video.addEventListener("pause", watch);
    track.addEventListener("mute", watch);
    track.addEventListener("unmute", watch);
    document.addEventListener("visibilitychange", watch);
    watch();
    return () => {
      disposed = true;
      window.clearTimeout(timer);
      video.removeEventListener("playing", ready);
      video.removeEventListener("resize", ready);
      video.removeEventListener("pause", watch);
      track.removeEventListener("mute", watch);
      track.removeEventListener("unmute", watch);
      document.removeEventListener("visibilitychange", watch);
      video.srcObject = null;
    };
  }, [track, userId, mine, media, attempt]);

  return (
    <>
      {track && (
        <video
          ref={ref}
          className={"mp-video" + (share ? " share" : mine && mirror ? " mirror" : "")}
          autoPlay
          playsInline
          muted
        />
      )}
      {phase !== "playing" && (
        <span className="mt-video-status" role="status">
          {phase === "stalled" ? (
            <button onClick={() => {
              if (!mine && (!track || recovered.current)) media.reconnectVideo(userId, track);
              retry();
            }}>
              重新播放{share ? "共享画面" : "视频"}
            </button>
          ) : share ? "正在连接共享画面…" : "正在连接视频…"}
        </span>
      )}
    </>
  );
}
