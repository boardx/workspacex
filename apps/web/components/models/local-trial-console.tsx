"use client";

import * as React from "react";
import Image from "next/image";
import { Activity, CheckCircle2, ImagePlus, Loader2, Mic, Play, RotateCcw, Square, Timer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/provider";
import type { LocalModelVisualKind } from "@/lib/local-model-lab-specs";
import { cn } from "@/lib/utils";

interface ConsoleProps {
  kind: LocalModelVisualKind;
  input: string;
  sample: string;
  voice: string;
  fast: boolean;
  recording: boolean;
  running: boolean;
  latency: number | null;
  inputImage: string | null;
  outputImage: string | null;
  audio: string | null;
  text: string;
  error: string | null;
  onInput: (value: string) => void;
  onVoice: (voice: string) => void;
  onQuality: (fast: boolean) => void;
  onFile: React.ChangeEventHandler<HTMLInputElement>;
  onRun: () => void;
  onCancel: () => void;
}

function Elapsed({ ms }: { ms: number | null }) {
  const { t } = useI18n();
  const [elapsed, setElapsed] = React.useState(0);
  React.useEffect(() => {
    if (ms !== null) return;
    const start = performance.now();
    const timer = setInterval(() => setElapsed(performance.now() - start), 500);
    return () => clearInterval(timer);
  }, [ms]);
  return (
    <span className="inline-flex items-center gap-1.5 font-mono text-12 text-muted-foreground">
      <Timer aria-hidden className="size-3.5" />
      {ms !== null && ms < 1000 ? t("shell.modelTrial.time", { ms }) : t("shell.modelTrial.seconds", { seconds: ((ms ?? elapsed) / 1000).toFixed(1) })}
    </span>
  );
}

export function TrialConsole(props: ConsoleProps) {
  const { t } = useI18n();
  const { kind, running, recording, input, inputImage, outputImage, error, text, audio, fast, latency } = props;
  const vision = kind === "ocr" || kind === "depth" || kind === "u2netp";
  const mic = kind === "stt";
  const passed = !error && !!(outputImage || text);
  const submit = !running && (mic || (vision ? !!inputImage : !!input.trim()));
  return (
    <div className="space-y-8">
      <div className="space-y-3">
        <div className="flex min-h-7 flex-wrap items-center justify-between gap-2">
          <span className="text-14 font-medium">{t("shell.modelTrial.sample")}</span>
          {!mic && !vision && (
            <Button variant="ghost" size="sm" className="-mr-2" disabled={running}
              onClick={() => props.onInput(props.sample)}>
              <RotateCcw aria-hidden className="size-3.5" />{t("shell.modelTrial.reset")}
            </Button>
          )}
        </div>
        {vision ? (
          <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-card border border-dashed border-border bg-panel p-5 text-13 transition-colors hover:bg-muted focus-within:ring-2 focus-within:ring-ring">
            <input type="file" className="sr-only" aria-label={t("shell.modelTrial.image")} accept="image/png,image/jpeg,image/webp"
              disabled={running} onChange={props.onFile} />
            {inputImage ? <Image width={180} height={96} unoptimized className="h-24 object-contain" src={inputImage} alt={t("shell.modelTrial.sample")} />
              : <ImagePlus aria-hidden className="mb-1 size-6 text-muted-foreground" />}
            {t("shell.modelTrial.image")}<span className="text-12 text-muted-foreground">{t("shell.modelTrial.types")}</span>
          </label>
        ) : mic ? (
          <div className="flex items-center gap-3 rounded-card border border-border bg-panel p-5 text-14">
            <Mic aria-hidden className={cn("size-5 shrink-0", recording && "text-destructive")} />
            {t("shell.modelTrial.read", { text: input })}
          </div>
        ) : (
          <textarea value={input} aria-label={t("shell.modelTrial.sample")} disabled={running}
            onChange={e => props.onInput(e.target.value)}
            className="block min-h-24 w-full resize-y rounded-card border border-border bg-card p-4 text-14 leading-relaxed shadow-sm focus-visible:border-ring focus-visible:ring-1 focus-visible:ring-ring"
            rows={3} />
        )}
        <div className="flex flex-wrap items-center gap-3">
          {kind === "flux2" && (
            <div className="flex flex-wrap items-center gap-3">
              <div role="group" aria-label={t("shell.modelTrial.quality")} className="flex rounded-control bg-muted p-1">
                {[true, false].map(quick => (
                  <button type="button" key={String(quick)} aria-pressed={fast === quick} disabled={running}
                    onClick={() => props.onQuality(quick)} className={cn("min-h-7 rounded-md px-3 text-12 font-medium",
                      fast === quick ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}>
                    {t(quick ? "shell.modelTrial.quick" : "shell.modelTrial.standard")}
                  </button>
                ))}
              </div>
              <span className="text-12 tabular-nums text-muted-foreground">{t(fast ? "shell.modelTrial.quickHint" : "shell.modelTrial.standardHint")}</span>
            </div>
          )}
          {kind === "tts" && (
            <label className="flex items-center gap-2 text-13 text-muted-foreground">{t("shell.modelTrial.voice")}
              <select className="h-9 rounded-control border border-border bg-card px-3 text-foreground"
                value={props.voice} disabled={running} onChange={e => props.onVoice(e.target.value)}>
                {["Vivian", "Serena", "Ryan", "Uncle_Fu"].map(name => <option key={name}>{name}</option>)}
              </select>
            </label>
          )}
          <div className="ml-auto flex gap-2">
            {running && !mic && <Button type="button" variant="outline" onClick={props.onCancel}>{t("shell.modelTrial.stopWaiting")}</Button>}
            <Button type="button" variant={recording ? "destructive" : "primary"} disabled={!submit}
              onClick={props.onRun} data-testid="run-model-lab-test-btn" className="min-w-32">
              {running ? <Loader2 aria-hidden className="size-4 animate-spin" /> : recording ? <Square aria-hidden className="size-4" />
                : mic ? <Mic aria-hidden className="size-4" /> : <Play aria-hidden className="size-4" />}
              {t(running ? "shell.modelTrial.busy" : recording ? "shell.modelTrial.stop" : mic ? "shell.modelTrial.record" : "shell.modelTrial.run")}
            </Button>
          </div>
        </div>
      </div>

      <div className="space-y-3 border-t border-border-subtle pt-6">
        <div className="flex min-h-6 flex-wrap items-center gap-3">
          <h3 className="text-14 font-medium">{t("shell.modelTrial.results")}</h3>
          {passed && <span role="status" className="inline-flex items-center gap-1.5 text-13 font-medium text-success">
            <CheckCircle2 aria-hidden className="size-4" />{t("shell.modelTrial.passed")}
          </span>}
          <span className="ml-auto">
            {(running || recording || latency !== null) && <Elapsed key={recording ? "rec" : "run"} ms={running || recording ? null : latency} />}
          </span>
        </div>
        {error ? <p role="alert" className="rounded-card border border-destructive/30 bg-destructive/10 p-4 text-13 text-destructive">{error}</p>
          : passed ? (
            <div data-testid="model-lab-output" className="space-y-3 rounded-card border border-border-subtle bg-panel p-4">
              {outputImage && <Image alt={t("shell.modelTrial.results")} width={512} height={512} unoptimized src={outputImage}
                className="mx-auto max-h-[39dvh] w-auto max-w-full rounded-control object-contain" />}
              {text && <p className="whitespace-pre-wrap break-words text-14 leading-relaxed">{text}</p>}
            </div>
          ) : (
            <div role="status" className="flex min-h-40 flex-col items-center justify-center gap-3 rounded-card border border-dashed border-border bg-panel px-4 py-6 text-center text-13 text-muted-foreground">
              {running ? <Loader2 className="size-6 animate-spin text-accent-foreground" aria-hidden /> : <Activity aria-hidden className="size-6" />}
              {t(recording ? "shell.modelTrial.recording" : running ? "shell.modelTrial.busy" : "shell.modelTrial.waiting")}
              {running && <span className="text-12">{t("shell.modelTrial.warming")}</span>}
            </div>
          )}
        {audio && <audio aria-label={t("shell.modelTrial.playback")} controls src={audio} className="w-full dark:[color-scheme:dark]" />}
      </div>
    </div>
  );
}
