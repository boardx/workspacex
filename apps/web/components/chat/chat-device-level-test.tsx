"use client";

import * as React from "react";
import { useI18n } from "@/lib/i18n/provider";

/** A local analyser only. No recorder, output connection or transcription session. */
export function DeviceLevelTest({ deviceId }: { deviceId: string | null }) {
  const { t } = useI18n();
  const [running, setRunning] = React.useState(false);
  const [failure, setFailure] = React.useState(false);
  const note = React.useId();
  const meter = React.useRef<HTMLMeterElement>(null);
  const dispose = React.useRef<(() => void) | null>(null);
  React.useLayoutEffect(() => {
    const leave = () => { dispose.current?.(); setRunning(false); };
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      dispose.current?.();
    };
  }, []);

  const checkLevel = async () => {
    if (dispose.current) {
      dispose.current();
      setRunning(false);
      return;
    }
    setFailure(false);
    setRunning(true);
    let context: AudioContext | undefined;
    let stream: MediaStream | undefined;
    let frame = 0;
    const stop = () => {
      if (dispose.current !== stop) return;
      dispose.current = null;
      window.cancelAnimationFrame(frame);
      stream?.getTracks().forEach(track => track.stop());
      void context?.close().catch(() => {});
    };
    dispose.current = stop;
    try {
      context = new AudioContext();
      const acquired = await navigator.mediaDevices.getUserMedia({
        audio: deviceId ? { deviceId: { exact: deviceId } } : true, video: false,
      });
      // Permission can resolve after Escape or after another test starts.
      if (dispose.current !== stop) {
        acquired.getTracks().forEach(track => track.stop());
        return;
      }
      stream = acquired;
      if (context.state === "suspended") await context.resume();
      if (dispose.current !== stop) return;
      const analyser = context.createAnalyser();
      analyser.fftSize = 512;
      context.createMediaStreamSource(stream).connect(analyser);
      const samples = new Float32Array(analyser.fftSize);
      const sample = () => {
        if (dispose.current !== stop) return;
        analyser.getFloatTimeDomainData(samples);
        const rms = Math.sqrt(samples.reduce((sum, x) => sum + x * x, 0) / samples.length);
        if (meter.current) meter.current.value = Math.min(1, rms * 5);
        frame = window.requestAnimationFrame(sample);
      };
      sample();
    } catch {
      if (dispose.current !== stop) return;
      stop();
      setRunning(false);
      setFailure(true);
    }
  };
  return <div className="border-t border-border-subtle px-2 py-1.5">
    <p id={note} className="text-11 text-muted-foreground">{t("chatComposer.checkInputNote")}</p>
    <button type="button" role="menuitem" className="transition-colors duration-fast min-h-8 w-full rounded-control text-left text-12 text-primary hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
      aria-describedby={note} data-testid="chat-mic-level-test" onClick={() => void checkLevel()}>
      {t(running ? "chatComposer.stopInputCheck" : "chatComposer.checkInput")}
    </button>
    {running && <meter className="block w-full" aria-label={t("chatComposer.level")} ref={meter} min={0} max={1} />}
    {failure && <p role="alert" className="text-12 text-destructive">{t("chatComposer.inputProblem")}</p>}
  </div>;
}
