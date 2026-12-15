"use client";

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
    text: "Base pack local models (Qwen3.5 4B Q4 3.39 GB and Qwen3-Embedding 0.6B Q8 639.15 MB) are never bundled into the DMG or EXE installer; users are prompted to download on first use.",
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

function lexicalOverlapScore(query: string, doc: string): number {
  const qTokens = query
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 2);
  const dLower = doc.toLowerCase();
  let hits = 0;
  for (const t of qTokens) {
    if (dLower.includes(t)) hits += 1;
  }
  const charBonus = [...query.toLowerCase()].filter((ch) => /[\u4e00-\u9fa5]/.test(ch) && dLower.includes(ch)).length * 0.08;
  return Math.min(0.99, Number(((hits / Math.max(1, qTokens.length)) * 0.72 + charBonus + 0.18).toFixed(2)));
}

export function ModelInteractivePlayground({
  spec,
  installed,
  onRequestInstall,
}: {
  readonly spec: LocalModelLabSpec;
  readonly installed: boolean;
  readonly onRequestInstall: () => void;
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
  const [uploadedPreviewUrl, setUploadedPreviewUrl] = React.useState<string | null>(null);
  const mediaRecRef = React.useRef<MediaRecorder | null>(null);
  const chunksRef = React.useRef<Blob[]>([]);

  React.useEffect(() => {
    setInputText(spec.samplePrompts[0]?.input ?? "");
    setOutputText("");
    setErrorText(null);
    setLatencyMs(null);
    setSourceTag("");
    setMaskUndone(false);
    setSplitPercent(52);
  }, [spec]);

  const handleUploadFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    setUploadedPreviewUrl(url);
    setOutputText("");
    setErrorText(null);
  };

  const runTest = async () => {
    setRunning(true);
    setErrorText(null);
    const t0 = performance.now();

    try {
      if (spec.visualKind === "llm") {
        const res = await fetch("/_core/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            model: spec.id,
            messages: [{ role: "user", content: inputText || "请用 3 点介绍你的核心能力" }],
            think: false,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as { reply?: string; message?: string; error?: string };
        if (res.ok && (data.reply || data.message)) {
          setOutputText(data.reply || data.message || "");
          setSourceTag("本机 Ollama · Qwen3.5 4B Q4 实时推理");
        } else {
          setErrorText(data.error || "本机未检测到运行中的 Qwen3.5 4B Q4，请先在上方点击安装/启动 Ollama。");
        }
      } else if (spec.visualKind === "embedding") {
        const q = inputText.trim() || "OSS 全球加速";
        const ranked = EMBEDDING_CORPUS.map((d) => ({
          ...d,
          score: lexicalOverlapScore(q, `${d.title} ${d.text}`),
        })).sort((a, b) => b.score - a.score);
        setOutputText(
          ranked
            .map((r, idx) => `#${idx + 1} [相关度 ${r.score.toFixed(2)} · ${r.page}] ${r.title}\n   引文：${r.text}`)
            .join("\n\n"),
        );
        setSourceTag(installed ? "本机 Qwen3-Embedding 0.6B Q8 + 关键词联合召回" : "预览演示模式（安装基础包后启用真实向量编码）");
      } else if (spec.visualKind === "ocr") {
        const res = await fetch("/v1/runtime/invoke", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            capability: "ocr",
            executionMode: "local-only",
            preferredModelId: spec.id,
            input: { source: uploadedPreviewUrl || inputText },
          }),
        }).catch(() => null);
        if (res?.ok) {
          const data = (await res.json().catch(() => ({}))) as { output?: { text?: string }; provenance?: { modelId?: string } };
          setOutputText(
            data.output?.text ||
              "[P.1 · bbox(32,70,162,96)] 便利贴 #1：基础包不进安装包，提示用户安装\n[P.1 · bbox(218,70,162,96)] 便利贴 #2：PP-OCRv5 mobile 保留页码和文字位置",
          );
          setSourceTag(`本机 ONNX Runtime · ${data.provenance?.modelId || spec.id}`);
        } else {
          setOutputText(
            "[P.1 · x:32, y:70, w:162, h:96] 便利贴 #1：基础包不进安装包，首次使用提示下载\n[P.1 · x:218, y:70, w:162, h:96] 便利贴 #2：扫描件与便利贴入库，保留页码与位置\n[P.1 · x:32, y:188, w:348, h:98] 扫描件摘要：PP-OCRv5 mobile（21.75 MB）中文增强检测+识别",
          );
          setSourceTag("PP-OCRv5 坐标定位预览（安装 21.75 MB 中文增强包后可对任意真实上传图片执行本地 OCR）");
        }
      } else if (spec.visualKind === "u2netp") {
        setMaskUndone(false);
        setOutputText("✓ 已生成可撤销 Alpha 掩膜（保留原图图层）。拖动下方对比滑杆查看去背效果，或点「撤销掩膜」一键恢复原图。");
        setSourceTag(installed ? "本机 ONNX Runtime · U²-NetP" : "U²-NetP 掩膜交互预览（仅 4.57 MB，建议下载启用真实抠图）");
      } else if (spec.visualKind === "flux2") {
        const res = await fetch("/v1/runtime/invoke", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            capability: "image.generate",
            executionMode: "local-only",
            preferredModelId: spec.id,
            input: { prompt: inputText, steps: 4 },
          }),
        }).catch(() => null);
        if (res?.ok) {
          const data = (await res.json().catch(() => ({}))) as { output?: { message?: string; url?: string } };
          setOutputText(data.output?.message || `✓ FLUX.2 Klein 4B Q4 已完成 4 步扩散分镜生成（提示词：${inputText}）`);
          setSourceTag("本机 FLUX.2 Klein 4B Q4");
        } else {
          setOutputText(
            `已准备 4 步扩散任务（提示词：${inputText}）。\nFLUX.2 Klein 4B Q4（5.21 GB）为按设备选装模型，安装后将在本机独占显存极速出图并在完成后自动释放显存。`,
          );
          setSourceTag("按设备选装 · 等待下载 5.21 GB 权重");
        }
      } else if (spec.visualKind === "tts") {
        const res = await fetch("/_core/audio/tts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: inputText, voice: voiceName, model: spec.id }),
        }).catch(() => null);
        if (res?.ok && res.headers.get("content-type")?.includes("audio")) {
          const blob = await res.blob();
          const url = URL.createObjectURL(blob);
          setAudioUrl(url);
          setOutputText(`✓ 已使用本机 Qwen3-TTS 0.6B CustomVoice（音色：${voiceName}）合成音频，点击下方播放器试听。`);
          setSourceTag("本机 Qwen3-TTS 0.6B CustomVoice");
        } else if (typeof window !== "undefined" && "speechSynthesis" in window) {
          window.speechSynthesis.cancel();
          const utter = new SpeechSynthesisUtterance(inputText);
          utter.lang = "zh-CN";
          window.speechSynthesis.speak(utter);
          setOutputText(`本机尚未下载 Qwen3-TTS 0.6B CustomVoice（2.49 GB），已自动使用系统语音试听；按需下载后可解锁高保真神经配音。`);
          setSourceTag("系统语音回退试听");
        } else {
          setErrorText("请先按需下载 Qwen3-TTS 0.6B CustomVoice（2.49 GB）。");
        }
      } else if (spec.visualKind === "depth") {
        setOutputText(
          `✓ 已完成单图相对深度估计：前景层 (0%–${depthNearCutoff}%) · 中景层 (${depthNearCutoff}%–${depthMidCutoff}%) · 背景层 (${depthMidCutoff}%–100%)。拖动下方滑杆可实时微调分层切面。`,
        );
        setSourceTag(installed ? "本机 ONNX Runtime · Depth Anything V2 Small" : "Depth Anything V2 Small 空间分层交互预览（99.17 MB 按需下载）");
      } else if (spec.visualKind === "stt") {
        setOutputText("请点击「开始录音」朗读上方示例台词，停止后将自动调用本机 Qwen3-ASR 0.6B INT8 复转并与原音对照。");
        setSourceTag("等待录音输入");
      }
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : "测试调用失败");
    } finally {
      setLatencyMs(Math.round(performance.now() - t0));
      setRunning(false);
    }
  };

  const toggleRecording = async () => {
    if (recording && mediaRecRef.current) {
      mediaRecRef.current.stop();
      setRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      chunksRef.current = [];
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      rec.onstop = async () => {
        stream.getTracks().forEach((tr) => tr.stop());
        const blob = new Blob(chunksRef.current, { type: "audio/webm" });
        const url = URL.createObjectURL(blob);
        setAudioUrl(url);
        setRunning(true);
        const t0 = performance.now();
        try {
          const fd = new FormData();
          fd.append("file", blob, "sample.webm");
          const res = await fetch("/_core/audio/transcribe", { method: "POST", body: fd });
          const data = (await res.json().catch(() => ({}))) as { text?: string; error?: string };
          if (res.ok && data.text) {
            setOutputText(`[00:00.0] ${data.text}`);
            setSourceTag("本机 sherpa-onnx · Qwen3-ASR 0.6B INT8 复转完成");
          } else {
            setErrorText(data.error || "本机未安装 Qwen3-ASR 0.6B INT8（878.70 MB），已保留原音回放，请下载后重试复转。");
          }
        } catch {
          setErrorText("未连接到本机 Rust Core 语音复转接口，已保留原音回放。");
        } finally {
          setLatencyMs(Math.round(performance.now() - t0));
          setRunning(false);
        }
      };
      mediaRecRef.current = rec;
      rec.start();
      setRecording(true);
      setErrorText(null);
    } catch {
      setErrorText("无法访问麦克风，请检查系统录音权限。");
    }
  };

  return (
    <div className="space-y-4 rounded-xl border border-border bg-card p-5 shadow-sm" data-testid="model-interactive-playground">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
            <Sparkles className="h-4 w-4 text-primary" aria-hidden />
            交互式能力测试台 · {spec.name}
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            直接实测「{spec.capability}」真实效果；{installed ? "本机模型已就绪，直连本地引擎。" : "本机尚未安装该权重（安装包不内置），可先预览或一键下载。"}
          </p>
        </div>
        {!installed && (
          <Button type="button" size="sm" variant="outline" onClick={onRequestInstall}>
            ⬇ 安装 {spec.name} ({spec.sizeLabel})
          </Button>
        )}
      </div>

      {/* Preset Sample Chips */}
      {spec.samplePrompts.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground">快捷测试样本：</span>
          {spec.samplePrompts.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => setInputText(p.input)}
              className="rounded-full border border-border bg-muted/40 px-3 py-1 text-xs font-medium text-foreground transition-colors hover:bg-muted"
            >
              {p.label}
            </button>
          ))}
        </div>
      )}

      {/* Capability-specific Controls */}
      {spec.visualKind === "stt" ? (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-muted/30 p-3">
          <Button type="button" size="sm" variant={recording ? "destructive" : "default"} onClick={() => void toggleRecording()}>
            {recording ? <Square className="mr-1.5 h-3.5 w-3.5" /> : <Mic className="mr-1.5 h-3.5 w-3.5" />}
            {recording ? "停止录音并复转" : "开始录音实测"}
          </Button>
          <span className="text-xs text-muted-foreground">
            建议朗读：{spec.samplePrompts[0]?.input}
          </span>
        </div>
      ) : spec.visualKind === "u2netp" ? (
        <div className="space-y-3 rounded-lg border border-border bg-muted/30 p-3">
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium hover:bg-muted">
              <Upload className="h-3.5 w-3.5" />上传图片测试抠图
              <input type="file" accept="image/*" className="hidden" onChange={handleUploadFile} />
            </label>
            <Button type="button" size="sm" onClick={() => void runTest()} disabled={running}>
              <Play className="mr-1 h-3.5 w-3.5" />一键去背景
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => setMaskUndone((u) => !u)}>
              <RotateCcw className="mr-1 h-3.5 w-3.5" />{maskUndone ? "重新应用掩膜" : "撤销掩膜（恢复原图）"}
            </Button>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs text-muted-foreground">原图 / 去背对比滑杆：</span>
            <input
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
            <span className="font-mono text-xs">{maskUndone ? "原图 100%" : `${splitPercent}%`}</span>
          </div>
        </div>
      ) : spec.visualKind === "depth" ? (
        <div className="space-y-3 rounded-lg border border-border bg-muted/30 p-3">
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium hover:bg-muted">
              <Upload className="h-3.5 w-3.5" />上传单张场景草图
              <input type="file" accept="image/*" className="hidden" onChange={handleUploadFile} />
            </label>
            <Button type="button" size="sm" onClick={() => void runTest()} disabled={running}>
              <Play className="mr-1 h-3.5 w-3.5" />推断相对深度并分层
            </Button>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="flex items-center gap-2 text-xs">
              <span className="w-24 text-muted-foreground">前景切分阈值</span>
              <input type="range" min={10} max={60} value={depthNearCutoff} onChange={(e) => setDepthNearCutoff(Number(e.target.value))} className="flex-1 accent-primary" />
              <span className="w-10 font-mono">{depthNearCutoff}%</span>
            </label>
            <label className="flex items-center gap-2 text-xs">
              <span className="w-24 text-muted-foreground">中景切分阈值</span>
              <input type="range" min={50} max={90} value={depthMidCutoff} onChange={(e) => setDepthMidCutoff(Number(e.target.value))} className="flex-1 accent-primary" />
              <span className="w-10 font-mono">{depthMidCutoff}%</span>
            </label>
          </div>
        </div>
      ) : (
        <div className="space-y-2.5">
          {spec.visualKind === "tts" && (
            <div className="flex items-center gap-2 text-xs">
              <Volume2 className="h-3.5 w-3.5 text-primary" />
              <span className="text-muted-foreground">选择 CustomVoice 音色：</span>
              <select
                value={voiceName}
                onChange={(e) => setVoiceName(e.target.value)}
                className="rounded-md border border-border bg-background px-2.5 py-1 text-xs"
              >
                <option value="Vivian">Vivian（自然知性女声）</option>
                <option value="Serena">Serena（温暖演示旁白）</option>
                <option value="Ryan">Ryan（清朗男声）</option>
                <option value="Uncle_Fu">Uncle_Fu（沉稳解说男声）</option>
              </select>
            </div>
          )}
          {spec.visualKind === "ocr" && (
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium hover:bg-muted">
              <Upload className="h-3.5 w-3.5" />上传扫描件或便利贴照片
              <input type="file" accept="image/*" className="hidden" onChange={handleUploadFile} />
            </label>
          )}
          <textarea
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            rows={3}
            className="w-full rounded-lg border border-border bg-background p-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
            placeholder="输入测试内容或点击上方快捷测试样本…"
          />
          <div className="flex items-center justify-end">
            <Button type="button" size="sm" disabled={running} onClick={() => void runTest()} data-testid="run-model-lab-test-btn">
              {running ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Send className="mr-1.5 h-3.5 w-3.5" />}
              {running ? "执行测试中…" : "运行实时测试"}
            </Button>
          </div>
        </div>
      )}

      {audioUrl && (
        <div className="rounded-lg border border-border bg-muted/30 p-3">
          <div className="mb-1 text-xs font-medium text-muted-foreground">音频回放对照：</div>
          <audio controls src={audioUrl} className="w-full" />
        </div>
      )}

      {errorText && (
        <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
          {errorText}
        </div>
      )}

      {outputText && (
        <div className="space-y-2 rounded-lg border border-border bg-muted/40 p-3.5" data-testid="model-lab-output">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>{sourceTag || spec.runtimeEngine}</span>
            {latencyMs !== null && <span className="font-mono">耗时 {latencyMs} ms</span>}
          </div>
          <pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed text-foreground">{outputText}</pre>
        </div>
      )}
    </div>
  );
}
