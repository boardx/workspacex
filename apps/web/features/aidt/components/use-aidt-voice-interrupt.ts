"use client";

import { useEffect } from "react";

/** Listen locally only while the facilitator is speaking. */
export function useAidtVoiceInterrupt(listening: boolean, interrupt: () => void, unavailable: () => void) {
  useEffect(() => {
    if (!listening) return;
    let disposed = false;
    let stream: MediaStream | undefined;
    let context: AudioContext | undefined;
    let interval: number | undefined;

    async function listen() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true },
        });
        if (disposed) {
          stream.getTracks().forEach(track => track.stop());
          return;
        }
        context = new AudioContext();
        const analyser = context.createAnalyser();
        analyser.fftSize = 1024;
        context.createMediaStreamSource(stream).connect(analyser);
        await context.resume();
        if (disposed) return;
        const samples = new Float32Array(analyser.fftSize);
        let voicedFrames = 0;
        interval = window.setInterval(() => {
          analyser.getFloatTimeDomainData(samples);
          let energy = 0;
          for (const value of samples) energy += value * value;
          voicedFrames = energy / samples.length > 0.001 ? voicedFrames + 1 : 0;
          if (voicedFrames >= 3) {
            window.clearInterval(interval);
            interrupt();
          }
        }, 50);
      } catch {
        if (!disposed) unavailable();
      }
    }
    void listen();
    return () => {
      disposed = true;
      window.clearInterval(interval);
      stream?.getTracks().forEach(track => track.stop());
      if (context && context.state !== "closed") void context.close().catch(() => undefined);
    };
  }, [listening, interrupt, unavailable]);
}
