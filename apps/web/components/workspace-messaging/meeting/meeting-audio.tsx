"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import type { MeetingMediaState } from "@/lib/workspace-messaging/meeting-media";
import { setMeetingPlaybackActive } from "@/lib/workspace-messaging/meeting-speech";

interface PlayerProps {
  stream: MediaStream;
  controls?: HTMLElement | null;
  muted?: boolean;
  volume?: number;
}

// Retain native WebRTC playback for the browser's echo reference. Do not
// route remote voices through a second Web Audio destination.
export function MeetingPlayback({ media, people, selfId, controls }: {
  media: Pick<MeetingMediaState, "local" | "remote">;
  people: readonly { userId: string; muted: boolean; micVersion?: number }[];
  selfId: string;
  controls?: HTMLElement | null;
}) {
  const tracks = new Set(media.local.getAudioTracks());
  const players: (PlayerProps & { id: string })[] = [];
  const played = new Set([selfId]);
  for (const { userId, muted, micVersion } of people) {
    if (played.has(userId)) continue;
    const stream = media.remote.get(userId);
    const track = stream?.getAudioTracks()[0];
    if (!stream || !track || track.readyState === "ended" || tracks.has(track)) continue;
    played.add(userId);
    tracks.add(track);
    // Silence the renderer immediately on moderator mute, even while the
    // publisher is still replacing its sender track.
    players.push({ id: userId, stream, muted: muted && (micVersion ?? 0) > 0 });
  }
  // Equal-power headroom for overlapping open mics. Adding video-only or
  // muted seats does not turn down a solo speaker.
  const volume = 1 / Math.sqrt(Math.max(1, players.filter((p) => !p.muted).length));
  return players.map(({ id, stream, muted }) => (
    <MeetingAudio key={id} stream={stream} controls={controls} volume={volume} muted={muted} />
  ));
}

export function MeetingAudio({ stream, controls, volume = 1, muted = false }: PlayerProps) {
  const ref = React.useRef<HTMLAudioElement>(null);
  const retry = React.useRef<() => void>(() => {});
  const syncOutput = React.useRef<() => void>();
  const [blocked, setBlocked] = React.useState(false);
  const track = stream.getAudioTracks()[0];

  React.useLayoutEffect(() => {
    if (ref.current) ref.current.volume = volume;
    syncOutput.current?.();
  }, [volume, muted]);

  React.useEffect(() => {
    setBlocked(false);
    if (!track) return;
    const audio = ref.current!;
    let version = 0;
    let timeout: number | undefined;
    let state: "idle" | "pending" | "playing" | "paused" = "idle";
    // Camera and share state changes can replace the outer MediaStream while
    // the same speaker is still talking. Keep the player bound to their voice.
    audio.srcObject = new MediaStream([track]);
    const sync = () => setMeetingPlaybackActive(track,
      state === "playing" && !audio.paused && !audio.muted && audio.volume > 0 &&
      !track.muted && track.enabled !== false && track.readyState === "live");
    const settle = (next: "idle" | "playing" | "paused", blocked = false) => {
      ++version;
      window.clearTimeout(timeout);
      state = next;
      sync();
      setBlocked(blocked);
    };
    const started = () => settle("playing");
    const ended = () => settle("idle");
    const waiting = () => {
      if (state === "playing") settle("idle");
    };
    const play = () => {
      if (state === "pending" || track.readyState === "ended") return;
      state = "pending";
      sync();
      const request = ++version;
      const failed = () => {
        if (request === version) settle("idle", true);
      };
      try {
        void audio.play().then(() => {
          if (request === version) started();
        }, failed);
        // Some WebViews leave play() unresolved on a network change. Only
        // allocate a timeout for requests still outstanding after this turn.
        queueMicrotask(() => {
          if (request === version) timeout = window.setTimeout(failed, 8000);
        });
      } catch {
        failed();
      }
    };
    const resume = () => {
      if (state !== "paused" && !document.hidden && !audio.muted && !track.muted && audio.paused) play();
      else sync();
    };
    const paused = () => {
      if (!audio.paused || state === "paused") return;
      // Keep an interrupted receiver eligible for unmute recovery. Respect
      // a potential media-key pause when the foreground track is healthy.
      if (document.hidden || track.muted || track.readyState === "ended") settle("idle");
      else settle("paused", true);
    };
    retry.current = play;
    syncOutput.current = sync;
    audio.addEventListener("playing", started);
    audio.addEventListener("pause", paused);
    audio.addEventListener("waiting", waiting);
    audio.addEventListener("volumechange", sync);
    track.addEventListener("ended", ended);
    track.addEventListener("mute", sync);
    track.addEventListener("unmute", resume);
    document.addEventListener("visibilitychange", resume);
    void play();
    return () => {
      ++version;
      window.clearTimeout(timeout);
      syncOutput.current = undefined;
      setMeetingPlaybackActive(track, false);
      audio.removeEventListener("playing", started);
      audio.removeEventListener("pause", paused);
      audio.removeEventListener("waiting", waiting);
      audio.removeEventListener("volumechange", sync);
      track.removeEventListener("ended", ended);
      track.removeEventListener("mute", sync);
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
      <audio ref={ref} autoPlay muted={muted} />
      {blocked && !muted && (controls ? createPortal(retryButton, controls) : retryButton)}
    </>
  );
}
