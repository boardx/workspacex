"use client";

import * as React from "react";
import { createPortal } from "react-dom";

export function MeetingAudio({ stream, controls }: { stream: MediaStream; controls?: HTMLElement | null }) {
  const ref = React.useRef<HTMLAudioElement>(null);
  const retry = React.useRef<() => void>(() => {});
  const [blocked, setBlocked] = React.useState(false);
  const track = stream.getAudioTracks()[0];

  React.useEffect(() => {
    setBlocked(false);
    if (!track) return;
    const audio = ref.current!;
    let version = 0;
    // Camera and share state changes can replace the outer MediaStream while
    // the same speaker is still talking. Keep the player bound to their voice.
    audio.srcObject = new MediaStream([track]);
    const play = async () => {
      const request = ++version;
      try {
        await audio.play();
        if (request === version) setBlocked(false);
      } catch {
        if (request === version) setBlocked(true);
      }
    };
    const resume = () => {
      if (!document.hidden && audio.paused && track.readyState !== "ended") void play();
    };
    const started = () => {
      ++version;
      setBlocked(false);
    };
    retry.current = play;
    audio.addEventListener("playing", started);
    track.addEventListener("unmute", resume);
    document.addEventListener("visibilitychange", resume);
    void play();
    return () => {
      ++version;
      audio.removeEventListener("playing", started);
      track.removeEventListener("unmute", resume);
      document.removeEventListener("visibilitychange", resume);
      audio.srcObject = null;
    };
  }, [track]);

  // A native modal makes buttons outside it inert. Move only the recovery
  // control, keeping the audio element and its track alive across minimize.
  const retryButton = (
    <button className="mp-primary mt-unblock" onClick={() => retry.current()}>
      点击播放会议声音
    </button>
  );
  return (
    <>
      <audio ref={ref} autoPlay />
      {blocked && (controls ? createPortal(retryButton, controls) : retryButton)}
    </>
  );
}
