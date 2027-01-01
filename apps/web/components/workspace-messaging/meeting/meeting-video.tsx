"use client";

import * as React from "react";
import type { MeetingMedia } from "@/lib/workspace-messaging/meeting-media";

type VideoProps = {
  track?: MediaStreamTrack;
  mirror?: boolean;
  share: boolean;
} & (
  | { userId: string; mine: boolean; media: MeetingMedia }
  | { userId?: never; mine: true; media?: never }
);

// A connected peer and a live track can precede the first decoded frame.
// Preview uses the same player without access to the meeting connection.
export function MeetingVideo({ track, userId, mine, mirror = true, share, media }: VideoProps) {
  const ref = React.useRef<HTMLVideoElement>(null);
  const [phase, setPhase] = React.useState<"waiting" | "playing" | "stalled" | "blocked" | "error">("waiting");
  const [frame, setFrame] = React.useState({ width: 0, height: 0 });
  const [attempt, retry] = React.useReducer((n: number) => n + 1, 0);
  const resume = React.useRef<(rebind: boolean) => void>();

  React.useEffect(() => {
    setPhase("waiting");
    if (!track) {
      if (mine) return;
      let refresh: number | undefined;
      let timeout: number | undefined;
      const clear = () => {
        window.clearTimeout(refresh);
        window.clearTimeout(timeout);
      };
      const sync = () => {
        clear();
        if (document.hidden) return;
        refresh = window.setTimeout(() => media.requestVideoState(userId, share), 3000);
        timeout = window.setTimeout(() => setPhase("stalled"), 8000);
      };
      document.addEventListener("visibilitychange", sync);
      sync();
      return () => {
        clear();
        document.removeEventListener("visibilitychange", sync);
      };
    }
    const video = ref.current!;
    let timer: number | undefined;
    let rebound = false;
    let requested = false;
    let disposed = false;
    let playVersion = 0;
    const clear = () => {
      window.clearTimeout(timer);
      timer = undefined;
    };
    const playable = () =>
      !track.muted && track.readyState === "live" && !video.paused &&
      video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && video.videoWidth > 0;
    const ready = () => {
      if (!playable()) return;
      clear();
      ++playVersion;
      requested = false;
      rebound = false;
      setFrame({ width: video.videoWidth, height: video.videoHeight });
      setPhase("playing");
    };
    const fail = (reason: "stalled" | "blocked" | "error") => {
      clear();
      ++playVersion;
      setPhase(reason);
    };
    const stalled = () => fail("stalled");
    // A local decoder reset cannot recover a dead receiver. Don't keep
    // replaying the same stream if a fresh binding has also failed.
    const decodeError = () => {
      if (!mine && (track.readyState === "ended" || track.muted || rebound)) stalled();
      else fail("error");
    };
    const play = () => {
      if (disposed || document.hidden) return;
      const request = ++playVersion;
      void video.play().catch((error) => {
        if (!disposed && request === playVersion && error.name === "NotAllowedError" &&
          !track.muted && track.readyState === "live") fail("blocked");
      });
    };
    const check = () => {
      timer = undefined;
      if (disposed || document.hidden) return;
      if (playable()) return ready();
      if (!rebound) {
        // Repair the element before considering any changes to the connection.
        rebound = true;
        video.srcObject = new MediaStream([track]);
        play();
        timer = window.setTimeout(check, 5000);
      } else if (!mine && !requested) {
        requested = true;
        timer = window.setTimeout(check, 5000);
        // Another track on this connection may still be carrying speech
        // or a presentation. Only an explicit receive retry can restart it here.
        media.requestVideoState(userId, share, track);
      } else {
        stalled();
      }
    };
    // Keep play() in the click handler's user activation, including on mobile.
    // A successful play request still needs a first-frame timeout.
    resume.current = (rebind) => {
      clear();
      setPhase("waiting");
      if (rebind) {
        rebound = true;
        video.srcObject = new MediaStream([track]);
      }
      timer = window.setTimeout(check, 3000);
      play();
    };
    const watch = () => {
      if (disposed) return;
      if (document.hidden) return clear();
      if (playable()) return ready();
      if (track.readyState === "ended") return stalled();
      setPhase("waiting");
      if (timer === undefined) timer = window.setTimeout(check, 3000);
      if (video.paused) play();
    };
    // Audio has its own player. Changing microphones must not reset video.
    video.muted = true;
    video.srcObject = new MediaStream([track]);
    const resumeEvents = ["loadeddata", "playing", "resize", "canplay"];
    const waitEvents = ["pause", "waiting", "stalled"];
    resumeEvents.forEach((event) => video.addEventListener(event, ready));
    waitEvents.forEach((event) => video.addEventListener(event, watch));
    video.addEventListener("error", decodeError);
    track.addEventListener("ended", stalled);
    track.addEventListener("mute", watch);
    track.addEventListener("unmute", watch);
    document.addEventListener("visibilitychange", watch);
    watch();
    return () => {
      disposed = true;
      resume.current = undefined;
      clear();
      resumeEvents.forEach((event) => video.removeEventListener(event, ready));
      waitEvents.forEach((event) => video.removeEventListener(event, watch));
      video.removeEventListener("error", decodeError);
      track.removeEventListener("ended", stalled);
      track.removeEventListener("mute", watch);
      track.removeEventListener("unmute", watch);
      document.removeEventListener("visibilitychange", watch);
      video.srcObject = null;
    };
  }, [track, userId, mine, media, attempt, share]);

  const receive = !mine && phase === "stalled";
  const retryVideo = () => {
    if (receive) {
      media.reconnectVideo(userId, track, share);
      retry();
    } else {
      resume.current?.(phase !== "blocked");
    }
  };

  return (
    <>
      {track && (
        <video
          ref={ref}
          className={"mp-video" + (share ? " share" : mine && mirror ? " mirror" : "")}
          data-portrait={frame.height > frame.width || undefined}
          autoPlay
          playsInline
          muted
        />
      )}
      {!media && phase === "playing" && frame.height > 0 && (
        <span className="mp-camera-size" data-testid="lobby-camera-size">
          {frame.width} × {frame.height}
        </span>
      )}
      {phase !== "playing" && (
        <span className="mt-video-status" role="status">
          {phase !== "waiting" ? (
            <button type="button" onClick={retryVideo}>
              {receive ? "重新接收" : phase === "blocked" ? "播放" : "重新播放"}{share ? "共享画面" : "视频"}
            </button>
          ) : share ? "正在加载共享画面…" : !media ? "正在预览摄像头…" : "正在加载视频…"}
        </span>
      )}
    </>
  );
}
