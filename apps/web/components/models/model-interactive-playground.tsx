"use client";

import Image from "next/image";
import { encodePcm16Wav16k, transcribeLocalAudioWav } from "@/lib/guest-chat-store";
import { isCloudWebRuntime } from "@/lib/model-routing-policy";
import * as React from "react";
import { useI18n } from "@/lib/i18n/provider";
import { localModelProbe } from "@/lib/local-model-probe";
import { Loader2, Mic, Play, RotateCcw, Send, Sparkles, Square, Upload, Volume2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { LocalModelLabSpec } from "@/lib/local-model-lab-specs";
import { TrialConsole } from "./local-trial-console";

const visionErrors = {
  VISION_INPUT: "shell.modelTrial.badImage",
  VISION_FAILED: "shell.modelTrial.failed",
  VISION_NO_TEXT: "shell.modelTrial.noText",
  VISION_TIMEOUT: "shell.modelTrial.timeout",
  VISION_NOT_INSTALLED: "shell.modelTrial.install",
  VISION_OFFLINE: "shell.modelTrial.offline",
} as const;

const EMBEDDING_CORPUS = [
  {
    id: "doc-1",
    page: "P.3",
    title: "OSS 全球加速发布方案",
    text: "WorkspaceX 桌面端发布切换到阿里云 oss-accelerate 全球加速 + Python oss2 16 线程断点分片上传，解决跨洋单流上传卡死问题。",
  },
  {
    id: "doc-2",
    page: "P.7",
    title: "Local Model Installer Policy",
    text: "Base pack local models (Qwen3.5 4B Q4 and Qwen3-Embedding 0.6B Q8) are never bundled into the DMG or EXE installer; users are prompted to download on first use.",
  },
  {
    id: "doc-3",
    page: "P.12",
    title: "3D 空间协作会议室",
    text: "修复高分屏 Retina 2x 画布溢出裁切问题，OrbitControls 支持左键旋转、滚轮缩放与右键平移。",
  },
  {
    id: "doc-4",
    page: "P.15",
    title: "多模态图像与音频增强",
    text: "PP-OCRv5 mobile 保留页码和二维文字坐标；U2-NetP 保留原图和可撤销掩膜；Depth Anything V2 Small 输出相对深度供用户调节空间分层。",
  },
];

export function ModelInteractivePlayground({
  spec,
  installed,
  onTrialBusy,
  onTrialResult,
}: {
  readonly spec: Pick<LocalModelLabSpec, "id" | "name" | "visualKind" | "samplePrompts" | "runtimeEngine">;
  readonly onTrialResult?: (id: string, passed: boolean) => void;
  readonly installed: boolean;
  readonly onTrialBusy?: (busy: boolean) => void;
}) {
  const { t, locale } = useI18n();
  const trial = !!onTrialBusy;
  const kind = spec.visualKind;
  const sample = trial && kind !== "depth" && kind !== "u2netp" && kind !== "ocr"
      ? t(`shell.modelTrial.${kind}`)
      : spec.samplePrompts[0]?.input ?? "";
  const [inputText, setInputText] = React.useState(sample);
  const [fast, setFast] = React.useState(true);
  const [visionOutput, setVisionOutput] = React.useState<string | null>(null);
  const request = React.useRef<AbortController | null>(null);
  const [reading, setReading] = React.useState(false);
  const [running, setRunning] = React.useState(false);
  const [latencyMs, setLatencyMs] = React.useState<number | null>(null);
  const [sourceTag, setSourceTag] = React.useState<string>("");
  const [outputText, setOutputText] = React.useState<string>("");
  const [errorText, setErrorText] = React.useState<string | null>(null);

  // Interactive visual controls for U2-NetP / Depth / TTS / ASR
  const [splitPercent, setSplitPercent] = React.useState(52);
  const [maskUndone, setMaskUndone] = React.useState(false);
  const [depthNearCutoff, setDepthNearCutoff] = React.useState(38);
  const [depthMidCutoff, setDepthMidCutoff] = React.useState(70);
  const [voiceName, setVoiceName] = React.useState("Vivian");
  const [recording, setRecording] = React.useState(false);
  const [audioUrl, setAudioUrl] = React.useState<string | null>(null);
  const [imageUrl, setImageUrl] = React.useState<string | null>(null);
  const mediaRecRef = React.useRef<MediaRecorder | null>(null);
  const active = React.useRef(false);
  const preview = !trial && (kind === "u2netp" || kind === "depth");
  const isOcr = spec.visualKind === "ocr";
  const busy = running || recording || reading;
  React.useEffect(() => { onTrialBusy?.(busy); }, [busy, onTrialBusy]);
  React.useEffect(() => {
    // Keep recordings below the single-segment limit of the local recognizer.
    if (!trial || !recording) return;
    const timer = setTimeout(() => {
      const rec = mediaRecRef.current;
      if (rec?.state === "recording") {
        rec.stop();
        setRunning(true);
        setRecording(false);
      }
    }, 24_000);
    return () => clearTimeout(timer);
  }, [recording, trial]);

  React.useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      request.current?.abort();
      const recorder = mediaRecRef.current;
      if (!recorder) return;
      recorder.onstop = null;
      recorder.stream.getTracks().forEach((track) => track.stop());
    };
  }, []);

  React.useEffect(() => () => {
    if (audioUrl?.startsWith("blob:")) URL.revokeObjectURL(audioUrl);
  }, [audioUrl]);

  const clearResult = () => {
    setLatencyMs(null);
    setVisionOutput(null);
    setOutputText("");
    setErrorText(null);
    setAudioUrl(null);
    setImageUrl(null);
  };

  const handleUploadFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";
    clearResult();
    // OCR travels as base64 JSON through Core's 2 MiB request limit.
    if (!trial && isOcr && file.size > 1_500_000) {
      setErrorText(t("shell.modelTrial.ocrLimit"));
      return;
    }
    if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 8 * 1024 * 1024) {
      setErrorText(t("shell.modelTrial.badImage"));
      return;
    }
    setReading(true);
    const reader = new FileReader();
    reader.onloadend = () => setReading(false);
    reader.onload = () => {
      if (typeof reader.result === "string") setImageUrl(reader.result);
    };
    reader.onerror = () => setErrorText(t("shell.modelTrial.badImage"));
    reader.readAsDataURL(file);
  };

  const runTest = async () => {
    if (running || reading || (!preview && !installed)) return;
    setRunning(true);
    setErrorText(null);
    setOutputText("");
    setAudioUrl(null);
    setVisionOutput(null);
    setLatencyMs(null);
    if (spec.visualKind === "flux2") setImageUrl(null);
    const t0 = performance.now();

    const controller = new AbortController();
    request.current = controller;
    const timeout = setTimeout(() => controller.abort(), kind === "flux2" ? 600_000 : 150_000);
    let passed = false;
    const probe = localModelProbe(spec.id, controller.signal, t, trial);
    try {
      setSourceTag(preview ? "交互示意，仅在浏览器内预览" : `本机 · ${spec.name}`);
      if (spec.visualKind === "llm") {
        const text = await probe.text("text.generate", {
          messages: [{ role: "user", content: inputText }],
          ...(trial && { think: false }),
        });
        setOutputText(text);
      } else if (spec.visualKind === "embedding") {
        const query = await probe.encode(inputText.trim());
        if (trial) {
          passed = true;
          setOutputText(t("shell.modelTrial.vector", { count: query.length }));
          return;
        }
        const ranked = [];
        for (const doc of EMBEDDING_CORPUS) {
          if (!active.current) return;
          const vector = await probe.encode(`${doc.title} ${doc.text}`);
          if (vector.length !== query.length) throw new Error("向量维度不一致。");
          const score = query.reduce((sum, v, i) => sum + v * vector[i]!, 0);
          ranked.push({ ...doc, score });
        }
        setOutputText(ranked.sort((a, b) => b.score - a.score).map((r, i) =>
          `#${i + 1} [相似度 ${r.score.toFixed(2)} · ${r.page}] ${r.title}\n   引文：${r.text}`
        ).join("\n\n"));
      } else if (trial && (isOcr || kind === "u2netp" || kind === "depth")) {
        if (!imageUrl) throw new Error("VISION_INPUT");
        const { runLocalVisionTrial } = await import("@/lib/local-vision-trial");
        const result = await runLocalVisionTrial(spec.id, imageUrl, controller.signal);
        setVisionOutput(result.imageUrl ?? null);
        setOutputText(result.text ?? "");
      } else if (isOcr) {
        if (!imageUrl) throw new Error("请先选择图片。");
        const text = await probe.text("document.ocr", { imageBase64: imageUrl.split(",")[1] });
        setOutputText(text);
      } else if (spec.visualKind === "u2netp") {
        setMaskUndone(false);
        setOutputText("拖动滑杆预览掩膜操作，可随时撤销。此示例使用固定形状，不会识别实际主体。");
      } else if (spec.visualKind === "flux2") {
        setImageUrl(await probe.image(inputText, trial && fast));
        if (!trial) setOutputText(locale === "en" ? "Image generated." : "已生成原型图。");
      } else if (spec.visualKind === "tts") {
        setAudioUrl(await probe.speech(inputText, voiceName.toLowerCase()));
        setOutputText(locale === "en" ? `Play the ${voiceName} sample.` : `音色 ${voiceName}，点击播放器试听。`);
      } else if (spec.visualKind === "depth") {
        setOutputText(`分层设置示例：前景 0–${depthNearCutoff}% · 中景 ${depthNearCutoff}–${depthMidCutoff}% · 背景 ${depthMidCutoff}–100%。`);
      }
      passed = true;
    } catch (err) {
      const code = err instanceof Error ? err.message : "";
      setErrorText(controller.signal.aborted ? t(controller.signal.reason === "stop" ? "shell.modelTrial.stopped" : "shell.modelTrial.timeout")
        : Object.hasOwn(visionErrors, code) ? t(visionErrors[code as keyof typeof visionErrors])
        : err instanceof Error && !(err instanceof TypeError || err instanceof SyntaxError) ? err.message : t("shell.modelTrial.failed"));
    } finally {
      clearTimeout(timeout);
      request.current = null;
      if (active.current && controller.signal.reason !== "stop") onTrialResult?.(spec.id, passed && !controller.signal.aborted);
      setLatencyMs(Math.round(performance.now() - t0));
      setRunning(false);
    }
  };

  const toggleRecording = async () => {
    if (!installed || running || isCloudWebRuntime()) return;
    if (recording && mediaRecRef.current) {
      setRunning(true);
      mediaRecRef.current.stop();
      setRecording(false);
      return;
    }
    let stream: MediaStream | undefined;
    setRunning(true);
    clearResult();
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!active.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      const rec = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      rec.onstop = async () => {
        rec.stream.getTracks().forEach((track) => track.stop());
        if (!active.current) return;
        const blob = new Blob(chunks, { type: rec.mimeType });
        setAudioUrl(URL.createObjectURL(blob));
        setRecording(false);
        setRunning(true);
        const t0 = performance.now();
        try {
          const audio = new AudioContext();
          const decoded = await audio.decodeAudioData(await blob.arrayBuffer()).finally(() => audio.close());
          if (!active.current || isCloudWebRuntime()) return;
          const wav = encodePcm16Wav16k(decoded.getChannelData(0), decoded.sampleRate);
          if (!active.current) return;
          const controller = new AbortController();
          request.current = controller;
          const timeout = setTimeout(() => controller.abort(), 120_000);
          const result = await transcribeLocalAudioWav(wav, {
            dictationLanguage: "auto", signal: controller.signal,
            fetchImpl: trial ? (url, init) => fetch(url, { ...init, redirect: "error" }) : undefined,
          })
            .finally(() => clearTimeout(timeout));
          if (controller.signal.aborted) throw new Error(t("shell.modelTrial.timeout"));
          if (!result.ok || !result.text?.trim()) throw new Error(result.error || t("shell.modelTrial.noSpeech"));
          if (trial && result.engine !== spec.id) throw new Error(t("shell.modelTrial.wrongSource"));
          setOutputText(result.text);
          if (active.current) onTrialResult?.(spec.id, true);
          setSourceTag(`本机 · ${result.engine || spec.name}`);
        } catch (error) {
          if (active.current) onTrialResult?.(spec.id, false);
          setErrorText(error instanceof Error ? error.message : t("shell.modelTrial.failed"));
        } finally {
          setLatencyMs(Math.round(performance.now() - t0));
          setRunning(false);
        }
      };
      mediaRecRef.current = rec;
      rec.start();
      setRecording(true);
    } catch {
      stream?.getTracks().forEach((track) => track.stop());
      setErrorText(t("shell.modelTrial.audioError"));
    } finally {
      setRunning(false);
    }
  };

  if (trial) {
    return <TrialConsole kind={kind} input={inputText} sample={sample} voice={voiceName} fast={fast}
      running={running} recording={recording} latency={latencyMs} inputImage={kind !== "flux2" ? imageUrl : null}
      outputImage={kind === "flux2" ? imageUrl : visionOutput} audio={audioUrl} text={outputText} error={errorText}
      onInput={value => { setInputText(value); clearResult(); }}
      onVoice={value => { setVoiceName(value); clearResult(); }}
      onQuality={quick => { if (fast !== quick) { setFast(quick); clearResult(); } }}
      onFile={handleUploadFile} onRun={() => void (kind === "stt" ? toggleRecording() : runTest())}
      onCancel={() => request.current?.abort("stop")} />;
  }

  return (
    <div className="space-y-4 rounded-xl border border-border bg-card p-5 shadow-sm" data-testid="model-interactive-playground">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-16 font-semibold text-foreground">
            <Sparkles className="h-4 w-4 text-primary" aria-hidden />
            交互式能力测试台 · {spec.name}
          </h2>
          <p className="mt-0.5 text-12 text-muted-foreground">
            {preview
              ? "这里演示参数调整，不执行模型推理。图片仅用于在浏览器中预览。"
              : installed ? "测试内容仅发送到本地模型服务。" : "请在桌面客户端安装模型后运行测试。"}
          </p>
        </div>
      </div>

      {/* Preset Sample Chips */}
      {!isOcr && !preview && spec.samplePrompts.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-12 text-muted-foreground">快捷测试样本：</span>
          {spec.samplePrompts.map((p) => (
            <button
              key={p.label}
              type="button"
              disabled={running}
              onClick={() => { setInputText(p.input); clearResult(); }}
              className="rounded-full border border-border bg-muted/40 px-3 py-1 text-12 font-medium text-foreground transition-colors hover:bg-muted"
            >
              {p.label}
            </button>
          ))}
        </div>
      )}

      {/* Capability-specific Controls */}
      {spec.visualKind === "stt" ? (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-muted/30 p-3">
          <Button type="button" size="sm" disabled={!installed || running} variant={recording ? "destructive" : "primary"} onClick={() => void toggleRecording()}>
            {recording ? <Square className="mr-1.5 h-3.5 w-3.5" /> : <Mic className="mr-1.5 h-3.5 w-3.5" />}
            {t(recording ? "shell.modelTrial.stop" : "shell.modelTrial.record")}
          </Button>
          <span className="text-12 text-muted-foreground">
            {t("shell.modelTrial.read", { text: inputText })}
          </span>
        </div>
      ) : spec.visualKind === "u2netp" ? (
        <div className="space-y-3 rounded-lg border border-border bg-muted/30 p-3">
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-12 font-medium transition-colors hover:bg-muted">
              <Upload className="h-3.5 w-3.5" />选择预览图片
              <input type="file" accept="image/*" className="hidden" onChange={handleUploadFile} />
            </label>
            <Button type="button" size="sm" onClick={() => void runTest()} disabled={running}>
              <Play className="mr-1 h-3.5 w-3.5" />预览示例掩膜
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => setMaskUndone((u) => !u)}>
              <RotateCcw className="mr-1 h-3.5 w-3.5" />{maskUndone ? "重新应用掩膜" : "撤销掩膜（恢复原图）"}
            </Button>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-12 text-muted-foreground">原图 / 示例掩膜：</span>
            <input
              aria-label="掩膜对比"
              type="range"
              min={0}
              max={100}
              value={maskUndone ? 100 : splitPercent}
              onChange={(e) => {
                setMaskUndone(false);
                setSplitPercent(Number(e.target.value));
              }}
              className="flex-1 accent-primary"
            />
            <span className="font-mono text-12">{maskUndone ? "原图 100%" : `${splitPercent}%`}</span>
          </div>
        </div>
      ) : spec.visualKind === "depth" ? (
        <div className="space-y-3 rounded-lg border border-border bg-muted/30 p-3">
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-12 font-medium transition-colors hover:bg-muted">
              <Upload className="h-3.5 w-3.5" />选择预览图片
              <input type="file" accept="image/*" className="hidden" onChange={handleUploadFile} />
            </label>
            <Button type="button" size="sm" onClick={() => void runTest()} disabled={running}>
              <Play className="mr-1 h-3.5 w-3.5" />查看分层设置
            </Button>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="flex items-center gap-2 text-12">
              <span className="w-24 text-muted-foreground">前景切分阈值</span>
              <input type="range" min={10} max={Math.min(60, depthMidCutoff - 1)} value={depthNearCutoff} onChange={(e) => setDepthNearCutoff(Number(e.target.value))} className="flex-1 accent-primary" />
              <span className="w-10 font-mono">{depthNearCutoff}%</span>
            </label>
            <label className="flex items-center gap-2 text-12">
              <span className="w-24 text-muted-foreground">中景切分阈值</span>
              <input type="range" min={Math.max(50, depthNearCutoff + 1)} max={90} value={depthMidCutoff} onChange={(e) => setDepthMidCutoff(Number(e.target.value))} className="flex-1 accent-primary" />
              <span className="w-10 font-mono">{depthMidCutoff}%</span>
            </label>
          </div>
        </div>
      ) : (
        <div className="space-y-2.5">
          {spec.visualKind === "tts" && (
            <div className="flex items-center gap-2 text-12">
              <Volume2 className="h-3.5 w-3.5 text-primary" />
              <span className="text-muted-foreground">{t("shell.modelTrial.voice")}</span>
              <select
                aria-label={t("shell.modelTrial.voice")}
                value={voiceName}
                disabled={running}
                onChange={(e) => { setVoiceName(e.target.value); clearResult(); }}
                className="rounded-md border border-border bg-background px-2.5 py-1 text-12"
              >
                <option value="Vivian">Vivian{locale === "zh-CN" && "（自然知性女声）"}</option>
                <option value="Serena">Serena{locale === "zh-CN" && "（温暖演示旁白）"}</option>
                <option value="Ryan">Ryan{locale === "zh-CN" && "（清朗男声）"}</option>
                <option value="Uncle_Fu">Uncle_Fu{locale === "zh-CN" && "（沉稳解说男声）"}</option>
              </select>
            </div>
          )}
          {spec.visualKind === "ocr" && (
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-12 font-medium transition-colors hover:bg-muted focus-within:ring-2 focus-within:ring-ring">
              <Upload className="h-3.5 w-3.5" />{t("shell.modelTrial.upload")}
              <input disabled={running} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={handleUploadFile} />
            </label>
          )}
          {!isOcr && (
            <label className="block space-y-2 text-13 font-medium">
              <textarea
                aria-label="模型测试内容"
                disabled={running}
                value={inputText}
                onChange={(e) => { setInputText(e.target.value); clearResult(); }}
                rows={3}
                className="block w-full rounded-lg border border-border bg-background p-3 text-14 font-normal [@media(max-height:500px)]:h-12 [@media(max-height:500px)]:py-2 text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                placeholder="输入测试内容或点击上方快捷测试样本…"
              />
            </label>
          )}
          <div className="flex items-center justify-end">
            <Button type="button" variant="secondary" size="sm"
              disabled={!installed || running || reading || (isOcr ? !imageUrl : !inputText.trim())}
              onClick={() => void runTest()} data-testid="run-model-lab-test-btn">
              {running ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Send aria-hidden className="size-3.5" />}
              {running ? "执行测试中…" : "运行实时测试"}
            </Button>
          </div>
        </div>
      )}

      {imageUrl && (
        <div className="relative h-64 overflow-hidden rounded-lg border border-border bg-muted">
          <Image
            src={imageUrl}
            alt={spec.visualKind === "flux2" ? "本地生成的图片" : "测试图片预览"}
            fill
            unoptimized
            className="object-contain"
            style={spec.visualKind === "u2netp" && !maskUndone
              ? { clipPath: `inset(0 ${100 - splitPercent}% 0 0 round 25%)` } : undefined}
          />
          {spec.visualKind === "depth" && [depthNearCutoff, depthMidCutoff].map((level) =>
            <div key={level} className="absolute inset-x-0 border-t-2 border-primary" style={{ top: `${level}%` }} />
          )}
        </div>
      )}

      {audioUrl && (
        <div className="rounded-lg border border-border bg-muted/30 p-3">
          <div className="mb-1 text-12 font-medium text-muted-foreground">{t("shell.modelTrial.playback")}</div>
          <audio controls src={audioUrl} className="w-full" />
        </div>
      )}

      {errorText && (
        <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-12 text-destructive">
          {errorText}
        </div>
      )}

      {outputText && (
        <div role="status" className="space-y-2 rounded-lg border border-border bg-muted/40 p-3.5" data-testid="model-lab-output">
          <div className="flex flex-wrap items-center justify-between gap-2 text-12 text-muted-foreground">
            <span>{sourceTag || spec.runtimeEngine}</span>
            {latencyMs !== null && <span className="font-mono">{t("shell.modelTrial.time", { ms: latencyMs })}</span>}
          </div>
          <pre className="whitespace-pre-wrap break-words font-sans text-14 leading-relaxed text-foreground">{outputText}</pre>
        </div>
      )}
    </div>
  );
}
