"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import type { MeetingMediaState } from "@/lib/workspace-messaging/meeting-media";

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
  const [blocked, setBlocked] = React.useState(false);
  const track = stream.getAudioTracks()[0];

  React.useLayoutEffect(() => {
    if (ref.current) ref.current.volume = volume;
  }, [volume]);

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
      <audio ref={ref} autoPlay muted={muted} />
      {blocked && !muted && (controls ? createPortal(retryButton, controls) : retryButton)}
    </>
  );
}
