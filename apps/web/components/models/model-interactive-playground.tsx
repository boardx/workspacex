"use client";

import Image from "next/image";
import { encodePcm16Wav16k, transcribeLocalAudioWav } from "@/lib/guest-chat-store";
import { isCloudWebRuntime } from "@/lib/model-routing-policy";
import * as React from "react";
import { Loader2, Mic, Play, RotateCcw, Send, Sparkles, Square, Upload, Volume2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { LocalModelLabSpec } from "@/lib/local-model-lab-specs";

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

async function postLocal(path: string, body: object) {
  if (isCloudWebRuntime()) throw new Error("仅可在本地客户端运行模型测试。");
  const response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await response.json() as {
    ok?: boolean;
    errorMessage?: string;
    error?: string;
    output?: { text?: string; embedding?: number[] };
    imageUrl?: string;
    audioBase64?: string;
  };
  if (!response.ok || data.ok !== true) {
    throw new Error(data.errorMessage || data.error || "本地调用失败，请检查模型和运行环境。");
  }
  return data;
}

async function invokeLocal(modelId: string, capability: string, input: object) {
  const { output } = await postLocal("/v1/capabilities/invoke", {
    capability,
    executionMode: "local-only",
    preferredModelId: modelId,
    cloudAuthorized: false,
    input,
  });
  if (!output) throw new Error("未返回模型输出。");
  return output;
}

async function encodeText(modelId: string, text: string) {
  const { embedding } = await invokeLocal(modelId, "embedding.encode", { text });
  if (!embedding?.length || !embedding.every(Number.isFinite)) throw new Error("未收到有效向量。");
  const norm = Math.sqrt(embedding.reduce((sum, v) => sum + v * v, 0));
  if (!norm) throw new Error("未收到有效向量。");
  return embedding.map((v) => v / norm);
}

export function ModelInteractivePlayground({
  spec,
  installed,
}: {
  readonly spec: LocalModelLabSpec;
  readonly installed: boolean;
}) {
  const [inputText, setInputText] = React.useState(spec.samplePrompts[0]?.input ?? "");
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
  const preview = spec.visualKind === "u2netp" || spec.visualKind === "depth";
  const isOcr = spec.visualKind === "ocr";

  React.useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      const recorder = mediaRecRef.current;
      if (!recorder) return;
      recorder.onstop = null;
      recorder.stream.getTracks().forEach((track) => track.stop());
    };
  }, []);

  React.useEffect(() => () => {
    if (audioUrl?.startsWith("blob:")) URL.revokeObjectURL(audioUrl);
  }, [audioUrl]);

  const handleUploadFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";
    setImageUrl(null);
    setOutputText("");
    if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 8 * 1024 * 1024) {
      setErrorText("请选择不超过 8 MB 的 PNG、JPEG 或 WebP 图片。");
      return;
    }
    setErrorText(null);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") setImageUrl(reader.result);
    };
    reader.onerror = () => setErrorText("无法读取图片，请重新选择。");
    reader.readAsDataURL(file);
  };

  const runTest = async () => {
    if (running || (!preview && !installed)) return;
    setRunning(true);
    setErrorText(null);
    setOutputText("");
    setAudioUrl(null);
    if (spec.visualKind === "flux2") setImageUrl(null);
    const t0 = performance.now();

    try {
      setSourceTag(preview ? "交互示意，仅在浏览器内预览" : `本机 · ${spec.name}`);
      if (spec.visualKind === "llm") {
        const { text } = await invokeLocal(spec.id, "text.generate", {
          messages: [{ role: "user", content: inputText }],
        });
        if (!text?.trim()) throw new Error("模型未返回回答。");
        setOutputText(text);
      } else if (spec.visualKind === "embedding") {
        const query = await encodeText(spec.id, inputText.trim());
        const ranked = [];
        for (const doc of EMBEDDING_CORPUS) {
          if (!active.current) return;
          const vector = await encodeText(spec.id, `${doc.title} ${doc.text}`);
          if (vector.length !== query.length) throw new Error("向量维度不一致。");
          const score = query.reduce((sum, v, i) => sum + v * vector[i]!, 0);
          ranked.push({ ...doc, score });
        }
        setOutputText(ranked.sort((a, b) => b.score - a.score).map((r, i) =>
          `#${i + 1} [相似度 ${r.score.toFixed(2)} · ${r.page}] ${r.title}\n   引文：${r.text}`
        ).join("\n\n"));
      } else if (isOcr) {
        if (!imageUrl) throw new Error("请先选择图片。");
        const { text } = await invokeLocal(spec.id, "document.ocr", { imageBase64: imageUrl.split(",")[1] });
        if (!text?.trim()) throw new Error("未识别到文字，请检查图片和本地 OCR 服务。");
        setOutputText(text);
      } else if (spec.visualKind === "u2netp") {
        setMaskUndone(false);
        setOutputText("拖动滑杆预览掩膜操作，可随时撤销。此示例使用固定形状，不会识别实际主体。");
      } else if (spec.visualKind === "flux2") {
        const result = await postLocal("/_core/models/image/generate", { policyPreset: "local-only", prompt: inputText });
        if (!result.imageUrl?.startsWith("/_core/generated-images/")) throw new Error("未返回本地生成图片。");
        setImageUrl(result.imageUrl);
        setOutputText("已生成原型图。");
      } else if (spec.visualKind === "tts") {
        const { audioBase64 } = await postLocal("/_core/audio/tts", {
          text: inputText, speaker: voiceName.toLowerCase(),
        });
        if (!audioBase64) throw new Error("未返回本地合成音频。");
        setAudioUrl(`data:audio/wav;base64,${audioBase64}`);
        setOutputText(`音色 ${voiceName}，点击播放器试听。`);
      } else if (spec.visualKind === "depth") {
        setOutputText(`分层设置示例：前景 0–${depthNearCutoff}% · 中景 ${depthNearCutoff}–${depthMidCutoff}% · 背景 ${depthMidCutoff}–100%。`);
      }
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : "本地测试失败");
    } finally {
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
    setAudioUrl(null);
    setOutputText("");
    setErrorText(null);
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
          const result = await transcribeLocalAudioWav(wav, { dictationLanguage: "auto" });
          if (!result.ok || !result.text) throw new Error(result.error || "未识别到语音，请重试。");
          setOutputText(result.text);
          setSourceTag(`本机 · ${result.engine || spec.name}`);
        } catch (error) {
          setErrorText(error instanceof Error ? error.message : "本地转写失败，已保留原音回放。");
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
      setErrorText("无法访问麦克风，请检查系统录音权限。");
    } finally {
      setRunning(false);
    }
  };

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
              onClick={() => setInputText(p.input)}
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
            {recording ? "停止录音并复转" : "开始录音实测"}
          </Button>
          <span className="text-12 text-muted-foreground">
            建议朗读：{inputText}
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
              <span className="text-muted-foreground">选择 CustomVoice 音色：</span>
              <select
                value={voiceName}
                onChange={(e) => setVoiceName(e.target.value)}
                className="rounded-md border border-border bg-background px-2.5 py-1 text-12"
              >
                <option value="Vivian">Vivian（自然知性女声）</option>
                <option value="Serena">Serena（温暖演示旁白）</option>
                <option value="Ryan">Ryan（清朗男声）</option>
                <option value="Uncle_Fu">Uncle_Fu（沉稳解说男声）</option>
              </select>
            </div>
          )}
          {spec.visualKind === "ocr" && (
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-12 font-medium transition-colors hover:bg-muted">
              <Upload className="h-3.5 w-3.5" />上传扫描件或便利贴照片
              <input type="file" accept="image/*" className="hidden" onChange={handleUploadFile} />
            </label>
          )}
          {!isOcr && <textarea
            aria-label="模型测试内容"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            rows={3}
            className="w-full rounded-lg border border-border bg-background p-3 text-14 text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            placeholder="输入测试内容或点击上方快捷测试样本…"
          />}
          <div className="flex items-center justify-end">
            <Button type="button" size="sm" disabled={!installed || running || (isOcr ? !imageUrl : !inputText.trim())} onClick={() => void runTest()} data-testid="run-model-lab-test-btn">
              {running ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Send className="mr-1.5 h-3.5 w-3.5" />}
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
          <div className="mb-1 text-12 font-medium text-muted-foreground">音频回放对照：</div>
          <audio controls src={audioUrl} className="w-full" />
        </div>
      )}

      {errorText && (
        <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-12 text-destructive">
          {errorText}
        </div>
      )}

      {outputText && (
        <div className="space-y-2 rounded-lg border border-border bg-muted/40 p-3.5" data-testid="model-lab-output">
          <div className="flex flex-wrap items-center justify-between gap-2 text-12 text-muted-foreground">
            <span>{sourceTag || spec.runtimeEngine}</span>
            {latencyMs !== null && <span className="font-mono">耗时 {latencyMs} ms</span>}
          </div>
          <pre className="whitespace-pre-wrap font-sans text-14 leading-relaxed text-foreground">{outputText}</pre>
        </div>
      )}
    </div>
  );
}
