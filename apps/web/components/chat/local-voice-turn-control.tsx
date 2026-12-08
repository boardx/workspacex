"use client";

import * as React from "react";
import { AudioLines } from "lucide-react";
import { useI18n } from "@/lib/i18n/provider";
import type { ComposerVoiceSession } from "@/lib/use-composer-voice-session";
import type { NativeChatComposerProps } from "./native-chat-composer";

function desktopVoice() {
  return (window as Window & {
    workspaceXDesktop?: {
      checkLocalVoice?: () => Promise<boolean>;
      speakLocally?: (text: string) => Promise<ArrayBuffer | null>;
      cancelLocalSpeech?: () => Promise<void>;
    };
  }).workspaceXDesktop;
}

type State = "idle" | "capture" | "finishing" | "responding" | "playing";

export function LocalVoiceTurnControl({ enabled, disabled, inputDraft, voice, send, messages }: {
  readonly enabled: boolean;
  readonly disabled: boolean;
  readonly inputDraft: string;
  readonly voice: ComposerVoiceSession;
  readonly send: NativeChatComposerProps["send"];
  readonly messages: () => NativeChatComposerProps["agent"]["messages"];
}): React.ReactElement | null {
  const { t } = useI18n();
  const [available, setAvailable] = React.useState(false);
  const [state, setState] = React.useState<State>("idle");
  const [error, setError] = React.useState("");
  const generation = React.useRef(0);
  const submitted = React.useRef(false);
  const player = React.useRef<HTMLAudioElement | null>(null);
  React.useEffect(() => {
    setAvailable(false);
    if (!enabled) return;
    let canceled = false;
    void desktopVoice()?.checkLocalVoice?.().then(value => {
      if (!canceled) setAvailable(value);
    }).catch(() => undefined);
    return () => {
      canceled = true;
      // Invalidate the active turn, which can start after this effect.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      generation.current++;
      player.current?.pause();
      void desktopVoice()?.cancelLocalSpeech?.().catch(() => undefined);
    };
  }, [enabled]);

  React.useEffect(() => {
    if (state !== "capture" && state !== "finishing") return;
    if (voice.phase === "error") {
      setState("idle");
      setError(t("chatComposer.localVoice.transcriptionFailed"));
      return;
    }
    if (voice.phase !== "done" || submitted.current) return;
    if (state === "capture") {
      setState("idle");
      return;
    }
    submitted.current = true;
    const text = inputDraft.trim();
    if (!text) {
      setState("idle");
      voice.dismiss();
      setError(t("chatComposer.localVoice.empty"));
      return;
    }
    const turn = ++generation.current;
    const id = crypto.randomUUID();
    setState("responding");
    void (async () => {
      try {
        const accepted = await send(text, { attachments: [], clientMessageId: id });
        if (!accepted || turn !== generation.current) return;
        const timeline = messages();
        const user = timeline.findIndex(message => message.id === id && message.role === "user");
        if (user < 0) return;
        const answer = timeline.slice(user + 1).find(message => message.role === "user"
          || (message.role === "assistant" && typeof message.content === "string" && message.content.trim() !== ""));
        if (answer?.role !== "assistant" || typeof answer.content !== "string") return;
        const wav = await desktopVoice()?.speakLocally?.(answer.content);
        if (turn !== generation.current) return;
        if (!wav) {
          setError(t("chatComposer.localVoice.playbackFailed"));
          return;
        }
        const url = URL.createObjectURL(new Blob([wav], { type: "audio/wav" }));
        const audio = new Audio(url);
        player.current = audio;
        const release = () => {
          URL.revokeObjectURL(url);
          if (player.current === audio) player.current = null;
          if (turn === generation.current) setState("idle");
        };
        audio.addEventListener("ended", release, { once: true });
        audio.addEventListener("error", () => {
          if (turn === generation.current) setError(t("chatComposer.localVoice.playbackFailed"));
          release();
        }, { once: true });
        audio.addEventListener("pause", release, { once: true });
        setState("playing");
        try { await audio.play(); } catch (cause) { release(); throw cause; }
      } catch {
        if (turn === generation.current) setError(t("chatComposer.localVoice.playbackFailed"));
      } finally {
        if (turn === generation.current && player.current === null) setState("idle");
      }
    })();
  }, [state, voice, inputDraft, messages, send, t]);

  if (!enabled || !available) return null;
  function act(): void {
    setError("");
    if (state === "idle") {
      submitted.current = false;
      setState("capture");
      voice.start();
    } else if (state === "capture") {
      setState("finishing");
      voice.finish();
    } else {
      generation.current++;
      player.current?.pause();
      void desktopVoice()?.cancelLocalSpeech?.().catch(() => undefined);
      setState("idle");
    }
  }

  const label = {
    idle: "chatComposer.localVoice.start",
    capture: "chatComposer.localVoice.finish",
    finishing: "chatComposer.localVoice.transcribing",
    responding: "chatComposer.localVoice.stopWaiting",
    playing: "chatComposer.localVoice.stopPlayback",
  } as const;
  const canStart = voice.phase === "idle" || voice.phase === "error";
  const canFinish = voice.phase === "listening" || voice.phase === "paused";
  const buttonDisabled = state === "idle" ? disabled || Boolean(inputDraft.trim()) || !canStart
    : state === "finishing" || (state === "capture" && !canFinish);
  return (
    <span className="inline-flex items-center gap-1.5">
      <button
        type="button"
        onClick={act}
        disabled={buttonDisabled}
        className="inline-flex min-h-8 items-center gap-1.5 rounded-control border border-border px-2 text-11 font-medium transition-colors duration-fast enabled:hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:bg-disabled disabled:text-disabled-foreground"
      >
        <AudioLines aria-hidden className="h-4 w-4" />
        {t(label[state])}
      </button>
      {state === "capture" || state === "finishing" ? (
        <button
          type="button"
          onClick={() => { voice.discard(); setState("idle"); }}
          className="rounded-control px-2 text-11 text-muted-foreground transition-colors duration-fast hover:bg-muted hover:text-foreground"
        >
          {t("chatComposer.localVoice.discard")}
        </button>
      ) : null}
      {error ? <span className="text-11 text-destructive" role="status">{error}</span> : null}
    </span>
  );
}
