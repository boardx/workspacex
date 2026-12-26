"use client";

import { useEffect } from "react";
import { useEdition } from "./edition";
import { isGuestLocalSession } from "./guest-chat-store";
import { requiresLocalDictation } from "./local-dictation";
import { useAsrDraft, type UseAsrDraftOptions } from "./use-asr-draft";
import { useAudioInputDevices } from "./use-audio-input-devices";

/** Both Chat composers use the same capture device and the same draft-only ASR policy. */
export function useChatDictation(options: Pick<UseAsrDraftOptions, "sessionToken" | "getBaseText" | "onTranscript" | "locale" | "muted" | "preservePartialOnError">) {
  const edition = useEdition();
  const desktop = edition === "local" || requiresLocalDictation(options.sessionToken);
  const transport: UseAsrDraftOptions["transport"] = !desktop ? "realtime"
    : !options.sessionToken || isGuestLocalSession(options.sessionToken) ? "local" : "desktop";
  const micDevices = useAudioInputDevices();
  const speech = useAsrDraft({
    ...options,
    transport,
    autoReconnect: true,
    deviceId: micDevices.selectedDeviceId ?? undefined,
  });
  // Some browsers expose names only after capture starts and never fire devicechange.
  const { refresh } = micDevices;
  useEffect(() => {
    if (speech.listening) refresh();
  }, [speech.listening, refresh]);

  return { speech: { ...speech, transport: speech.transport ?? transport }, micDevices };
}
