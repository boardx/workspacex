"use client";

import * as React from "react";
import { Download, Film, Pause, Play, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { LocalModelLabSpec } from "@/lib/local-model-lab-specs";

const VIDEO_W = 960;
const VIDEO_H = 540;

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function drawVisualDemo(
  ctx: CanvasRenderingContext2D,
  spec: LocalModelLabSpec,
  t: number,
  sceneIdx: number,
) {
  const localT = (t % 4) / 4; // 0..1 within current 4s scene
  const vx = 500;
  const vy = 86;
  const vw = 412;
  const vh = 326;

  // Stage panel container
  drawRoundedRect(ctx, vx, vy, vw, vh, 20);
  ctx.fillStyle = "rgba(15, 23, 42, 0.72)";
  ctx.fill();
  ctx.strokeStyle = "rgba(148, 163, 184, 0.28)";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.save();
  drawRoundedRect(ctx, vx, vy, vw, vh, 20);
  ctx.clip();

  switch (spec.visualKind) {
    case "llm": {
      // Streaming Chinese meeting summary + design card
      const lines = [
        "【会议结论】基础包仅提示下载，安装包保持轻量",
        "【行动项 1】8 个本地模型配备独立演示与测试页",
        "【行动项 2】OSS 切换全球加速 16 线程防卡死",
        "【视觉读图】已识别 3 处导航层级优化建议 ✓",
      ];
      const visibleChars = Math.floor(((sceneIdx * 0.8 + localT) * 48) % 140) + 12;
      ctx.font = "600 15px system-ui, -apple-system, sans-serif";
      ctx.fillStyle = "#f8fafc";
      ctx.fillText("Qwen3.5 4B Q4 · 本机流式生成", vx + 24, vy + 38);

      let rem = visibleChars;
      lines.forEach((line, idx) => {
        const y = vy + 78 + idx * 54;
        drawRoundedRect(ctx, vx + 20, y - 22, vw - 40, 40, 10);
        ctx.fillStyle = idx === 3 ? "rgba(236,72,153,0.18)" : "rgba(30,41,59,0.9)";
        ctx.fill();
        const slice = line.slice(0, Math.max(0, rem));
        rem -= line.length;
        ctx.font = "500 14px system-ui, -apple-system, sans-serif";
        ctx.fillStyle = "#e2e8f0";
        ctx.fillText(slice, vx + 32, y + 3);
      });
      break;
    }
    case "embedding": {
      // Bilingual semantic vector cluster + citation highlight
      ctx.font = "600 15px system-ui, -apple-system, sans-serif";
      ctx.fillStyle = "#e0f2fe";
      ctx.fillText("中英向量空间 · 联合召回定位", vx + 24, vy + 38);

      const qx = vx + 94;
      const qy = vy + 175;
      const nodes = [
        { x: vx + 286, y: vy + 104, label: "OSS 加速方案 (0.94)", hot: true },
        { x: vx + 300, y: vy + 178, label: "Global Accelerate (0.91)", hot: true },
        { x: vx + 278, y: vy + 252, label: "本地模型轻量化 (0.62)", hot: false },
      ];
      nodes.forEach((n, idx) => {
        const pulse = 0.5 + 0.5 * Math.sin(t * 4 + idx);
        ctx.beginPath();
        ctx.moveTo(qx, qy);
        ctx.lineTo(n.x, n.y);
        ctx.strokeStyle = n.hot ? `rgba(56, 189, 248, ${0.45 + pulse * 0.45})` : "rgba(148,163,184,0.25)";
        ctx.lineWidth = n.hot ? 2.5 : 1.2;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(n.x, n.y, n.hot ? 9 : 6, 0, Math.PI * 2);
        ctx.fillStyle = n.hot ? "#38bdf8" : "#64748b";
        ctx.fill();

        ctx.font = "500 12.5px system-ui, sans-serif";
        ctx.fillStyle = n.hot ? "#f0f9ff" : "#94a3b8";
        ctx.fillText(n.label, n.x - 95, n.y - 14);
      });

      ctx.beginPath();
      ctx.arc(qx, qy, 14, 0, Math.PI * 2);
      ctx.fillStyle = "#f97316";
      ctx.fill();
      ctx.font = "600 12px system-ui, sans-serif";
      ctx.fillStyle = "#fff";
      ctx.fillText("Query", qx - 18, qy + 30);
      break;
    }
    case "stt": {
      // Audio waveform + synced Chinese transcript with playback cursor
      ctx.font = "600 15px system-ui, sans-serif";
      ctx.fillStyle = "#d1fae5";
      ctx.fillText("sherpa-onnx 离线复转 · 原音对照", vx + 24, vy + 38);

      const bars = 38;
      for (let i = 0; i < bars; i++) {
        const bx = vx + 24 + i * 9.6;
        const amp = 14 + Math.abs(Math.sin(t * 5 + i * 0.45)) * 46;
        const active = i / bars <= (t % 4) / 4;
        ctx.fillStyle = active ? "#10b981" : "rgba(148,163,184,0.32)";
        drawRoundedRect(ctx, bx, vy + 108 - amp / 2, 5.5, amp, 3);
        ctx.fill();
      }

      const captions = [
        "[00:02.1] 今天确认基础包仅首次提示安装",
        "[00:05.8] 录音复转支持点击逐字稿听原音",
        "[00:09.4] 全程离线运行，不上传任何音频",
      ];
      captions.forEach((cap, idx) => {
        const isCurrent = idx === sceneIdx % captions.length;
        const y = vy + 178 + idx * 44;
        drawRoundedRect(ctx, vx + 22, y - 20, vw - 44, 34, 8);
        ctx.fillStyle = isCurrent ? "rgba(16, 185, 129, 0.24)" : "rgba(30, 41, 59, 0.78)";
        ctx.fill();
        ctx.font = "500 13px ui-monospace, system-ui, sans-serif";
        ctx.fillStyle = isCurrent ? "#ecfdf5" : "#cbd5e1";
        ctx.fillText(cap, vx + 32, y + 2);
      });
      break;
    }
    case "ocr": {
      // Sticky notes + laser scan line + bounding boxes with coordinates
      ctx.font = "600 15px system-ui, sans-serif";
      ctx.fillStyle = "#fef3c7";
      ctx.fillText("PP-OCRv5 mobile · 坐标框与页码保留", vx + 24, vy + 38);

      const boxes = [
        { x: vx + 32, y: vy + 70, w: 162, h: 96, text: "便利贴 #1\n核心用户痛点", color: "#fde68a" },
        { x: vx + 218, y: vy + 70, w: 162, h: 96, text: "便利贴 #2\n优先级 P0", color: "#fbcfe8" },
        { x: vx + 32, y: vy + 188, w: 348, h: 98, text: "P.12 扫描件段落：[x:32, y:188] 已结构化入库", color: "#e2e8f0" },
      ];
      const scanY = vy + 64 + localT * 232;
      boxes.forEach((b) => {
        drawRoundedRect(ctx, b.x, b.y, b.w, b.h, 10);
        ctx.fillStyle = b.color;
        ctx.fill();
        ctx.font = "600 13px system-ui, sans-serif";
        ctx.fillStyle = "#0f172a";
        b.text.split("\n").forEach((ln, li) => ctx.fillText(ln, b.x + 12, b.y + 30 + li * 22));
        if (scanY > b.y + 15) {
          ctx.strokeStyle = "#f59e0b";
          ctx.lineWidth = 2.5;
          ctx.strokeRect(b.x - 3, b.y - 3, b.w + 6, b.h + 6);
        }
      });
      ctx.strokeStyle = "#fbbf24";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(vx + 20, scanY);
      ctx.lineTo(vx + vw - 20, scanY);
      ctx.stroke();
      break;
    }
    case "u2netp": {
      // Split slider: original background vs checkerboard cutout
      const splitX = vx + 40 + (0.2 + 0.6 * (0.5 + 0.5 * Math.sin(t * 2.1))) * (vw - 80);
      // Right side: transparent checkerboard
      const cell = 16;
      for (let cy = vy + 54; cy < vy + vh - 20; cy += cell) {
        for (let cx = vx + 24; cx < vx + vw - 24; cx += cell) {
          ctx.fillStyle = ((Math.floor(cx / cell) + Math.floor(cy / cell)) % 2 === 0) ? "#334155" : "#475569";
          ctx.fillRect(cx, cy, cell, cell);
        }
      }
      // Left side: original warm studio background
      ctx.fillStyle = "#b45309";
      ctx.fillRect(vx + 24, vy + 54, Math.max(0, splitX - (vx + 24)), vh - 74);

      // Foreground subject (product vase/mug silhouette)
      ctx.fillStyle = "#f8fafc";
      drawRoundedRect(ctx, vx + 158, vy + 106, 96, 146, 26);
      ctx.fill();
      ctx.strokeStyle = "#ec4899";
      ctx.lineWidth = 3;
      ctx.stroke();

      // Divider line
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(splitX, vy + 54);
      ctx.lineTo(splitX, vy + vh - 20);
      ctx.stroke();

      ctx.font = "600 14px system-ui, sans-serif";
      ctx.fillStyle = "#f8fafc";
      ctx.fillText("原图保留  ◀  可撤销 Alpha 掩膜  ▶  透明去背", vx + 34, vy + 36);
      break;
    }
    case "flux2": {
      // 4-step denoising progression from rough sketch to crisp storyboard
      const step = Math.min(4, Math.floor(localT * 4) + 1);
      ctx.font = "600 15px system-ui, sans-serif";
      ctx.fillStyle = "#fce7f3";
      ctx.fillText(`FLUX.2 Klein 4B · 第 ${step} / 4 步扩散成图`, vx + 24, vy + 38);

      drawRoundedRect(ctx, vx + 26, vy + 56, vw - 52, 238, 14);
      ctx.fillStyle = "#ffffff";
      ctx.fill();

      // Simplified pen-line storyboard evolving with step
      ctx.strokeStyle = step >= 3 ? "#0f172a" : "rgba(15,23,42,0.45)";
      ctx.lineWidth = step >= 3 ? 2.5 : 1.5;
      // Whiteboard frame
      ctx.strokeRect(vx + 72, vy + 86, 170, 108);
      if (step >= 2) {
        // Sticky notes on board
        ctx.strokeRect(vx + 92, vy + 106, 36, 30);
        ctx.strokeRect(vx + 142, vy + 106, 36, 30);
        ctx.strokeRect(vx + 192, vy + 106, 36, 30);
      }
      if (step >= 3) {
        // Two designer silhouettes
        ctx.beginPath();
        ctx.arc(vx + 292, vy + 132, 18, 0, Math.PI * 2);
        ctx.stroke();
        drawRoundedRect(ctx, vx + 266, vy + 156, 52, 92, 18);
        ctx.stroke();
      }
      if (step === 4) {
        ctx.fillStyle = "#0f172a";
        ctx.font = "600 13px system-ui, sans-serif";
        ctx.fillText("✓ 简化钢笔画分镜就绪（参考图构图锁定）", vx + 68, vy + 276);
      }
      break;
    }
    case "tts": {
      // Neural voice spectrum waves + voice badge
      ctx.font = "600 15px system-ui, sans-serif";
      ctx.fillStyle = "#cffafe";
      ctx.fillText("Qwen3-TTS CustomVoice · 中文自然配音", vx + 24, vy + 38);

      for (let layer = 0; layer < 3; layer++) {
        ctx.beginPath();
        for (let x = 0; x <= vw - 48; x += 6) {
          const y =
            vy +
            168 +
            Math.sin(x * 0.032 + t * (4 + layer) + layer * 1.4) * (24 + layer * 12) * Math.sin((x / (vw - 48)) * Math.PI);
          if (x === 0) ctx.moveTo(vx + 24 + x, y);
          else ctx.lineTo(vx + 24 + x, y);
        }
        ctx.strokeStyle = layer === 0 ? "#22d3ee" : layer === 1 ? "#818cf8" : "#f472b6";
        ctx.lineWidth = 3 - layer * 0.6;
        ctx.stroke();
      }

      drawRoundedRect(ctx, vx + 26, vy + 246, vw - 52, 46, 12);
      ctx.fillStyle = "rgba(30,41,59,0.9)";
      ctx.fill();
      ctx.font = "500 13px system-ui, sans-serif";
      ctx.fillStyle = "#e0f2fe";
      ctx.fillText("音色：Vivian · 24 kHz 神经语音 · 实时朗读原型旁白", vx + 42, vy + 274);
      break;
    }
    case "depth": {
      // Relative depth heatmap + 3 parallax depth planes
      ctx.font = "600 15px system-ui, sans-serif";
      ctx.fillStyle = "#ccfbf1";
      ctx.fillText("Depth Anything V2 Small · 相对深度空间分层", vx + 24, vy + 38);

      const shift = Math.sin(t * 2.2) * 14;
      const planes = [
        { label: "背景层 (Far)", x: vx + 46 - shift * 0.4, y: vy + 72, w: 320, h: 196, color: "rgba(30, 58, 138, 0.85)" },
        { label: "中景层 (Mid)", x: vx + 76 + shift * 0.3, y: vy + 102, w: 260, h: 152, color: "rgba(20, 184, 166, 0.82)" },
        { label: "前景层 (Near)", x: vx + 114 + shift, y: vy + 140, w: 184, h: 108, color: "rgba(249, 115, 22, 0.88)" },
      ];
      planes.forEach((p) => {
        drawRoundedRect(ctx, p.x, p.y, p.w, p.h, 14);
        ctx.fillStyle = p.color;
        ctx.fill();
        ctx.strokeStyle = "rgba(255,255,255,0.65)";
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.font = "600 13px system-ui, sans-serif";
        ctx.fillStyle = "#ffffff";
        ctx.fillText(p.label, p.x + 14, p.y + 26);
      });
      break;
    }
  }

  ctx.restore();
}

function renderVideoFrame(ctx: CanvasRenderingContext2D, spec: LocalModelLabSpec, currentTime: number) {
  const duration = spec.videoDurationSec;
  const t = ((currentTime % duration) + duration) % duration;
  const scene =
    spec.storyboard.find((s) => t >= s.startSec && t < s.endSec) ??
    spec.storyboard[spec.storyboard.length - 1]!;

  // Rich dark gradient background
  const bg = ctx.createLinearGradient(0, 0, VIDEO_W, VIDEO_H);
  bg.addColorStop(0, "#0b1020");
  bg.addColorStop(1, "#171f38");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, VIDEO_W, VIDEO_H);

  // Ambient glow
  const glow = ctx.createRadialGradient(220, 180, 10, 220, 180, 320);
  glow.addColorStop(0, `${spec.accentFrom}44`);
  glow.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, VIDEO_W, VIDEO_H);

  // Top header pill
  drawRoundedRect(ctx, 42, 34, 244, 30, 15);
  ctx.fillStyle = "rgba(255,255,255,0.1)";
  ctx.fill();
  ctx.font = "600 12.5px system-ui, -apple-system, sans-serif";
  ctx.fillStyle = "#f8fafc";
  ctx.fillText(`WorkspaceX 本地模型演示 · ${spec.sizeLabel}`, 56, 54);

  // Scene tag badge
  drawRoundedRect(ctx, 42, 92, 168, 28, 14);
  const tagGrad = ctx.createLinearGradient(42, 92, 210, 120);
  tagGrad.addColorStop(0, spec.accentFrom);
  tagGrad.addColorStop(1, spec.accentTo);
  ctx.fillStyle = tagGrad;
  ctx.fill();
  ctx.font = "700 13px system-ui, sans-serif";
  ctx.fillStyle = "#ffffff";
  ctx.fillText(scene.tag, 56, 111);

  // Model title
  ctx.font = "700 32px system-ui, -apple-system, sans-serif";
  ctx.fillStyle = "#ffffff";
  ctx.fillText(spec.name, 42, 166);

  // Scene headline
  ctx.font = "700 24px system-ui, -apple-system, sans-serif";
  ctx.fillStyle = "#f1f5f9";
  ctx.fillText(scene.headline, 42, 214);

  // Wrapped subtitle
  ctx.font = "400 16px system-ui, -apple-system, sans-serif";
  ctx.fillStyle = "#cbd5e1";
  const maxChars = 22;
  const subLines: string[] = [];
  for (let i = 0; i < scene.subtitle.length; i += maxChars) {
    subLines.push(scene.subtitle.slice(i, i + maxChars));
  }
  subLines.slice(0, 3).forEach((ln, idx) => {
    ctx.fillText(ln, 42, 256 + idx * 28);
  });

  // Metric highlight badge
  drawRoundedRect(ctx, 42, 356, 224, 42, 12);
  ctx.fillStyle = "rgba(255,255,255,0.08)";
  ctx.fill();
  ctx.strokeStyle = `${spec.accentFrom}aa`;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.font = "600 14px ui-monospace, system-ui, sans-serif";
  ctx.fillStyle = "#ffffff";
  ctx.fillText(`⚡ ${scene.metricBadge}`, 58, 382);

  // Right visual demo stage
  drawVisualDemo(ctx, spec, t, scene.index);

  // Bottom subtitle & progress bar
  drawRoundedRect(ctx, 42, 446, VIDEO_W - 84, 54, 14);
  ctx.fillStyle = "rgba(2, 6, 23, 0.72)";
  ctx.fill();
  ctx.font = "500 15px system-ui, -apple-system, sans-serif";
  ctx.fillStyle = "#f8fafc";
  ctx.fillText(`字幕：${scene.headline} — ${scene.subtitle}`, 60, 478);

  // Progress bar
  const barY = 516;
  ctx.fillStyle = "rgba(148,163,184,0.28)";
  ctx.fillRect(42, barY, VIDEO_W - 84, 6);
  ctx.fillStyle = tagGrad;
  ctx.fillRect(42, barY, ((VIDEO_W - 84) * t) / duration, 6);
}

export function ModelShowcaseVideoPlayer({ spec }: { readonly spec: LocalModelLabSpec }) {
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const [playing, setPlaying] = React.useState(true);
  const [currentTime, setCurrentTime] = React.useState(0);
  const [exporting, setExporting] = React.useState(false);
  const [exportNotice, setExportNotice] = React.useState<string | null>(null);
  const timeRef = React.useRef(0);
  const exportRef = React.useRef<MediaStream | null>(null);

  React.useEffect(() => {
    timeRef.current = 0;
    setCurrentTime(0);
    setPlaying(true);
    setExportNotice(null);
    return () => {
      exportRef.current?.getTracks().forEach((track) => track.stop());
      exportRef.current = null;
    };
  }, [spec.id]);

  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let rafId = 0;
    let lastTs = performance.now();

    const loop = (now: number) => {
      const dt = Math.min((now - lastTs) / 1000, 0.1);
      lastTs = now;
      if (playing) {
        timeRef.current = (timeRef.current + dt) % spec.videoDurationSec;
        setCurrentTime(timeRef.current);
      }
      renderVideoFrame(ctx, spec, timeRef.current);
      rafId = requestAnimationFrame(loop);
    };

    renderVideoFrame(ctx, spec, timeRef.current);
    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [spec, playing]);

  const activeScene =
    spec.storyboard.find((s) => currentTime >= s.startSec && currentTime < s.endSec) ??
    spec.storyboard[0]!;

  const handleJumpScene = (startSec: number) => {
    timeRef.current = startSec;
    setCurrentTime(startSec);
  };

  const handleExportWebm = async () => {
    const canvas = canvasRef.current;
    if (!canvas || typeof MediaRecorder === "undefined" || typeof canvas.captureStream !== "function") {
      setExportNotice("当前浏览器不支持 MediaRecorder 导出 WebM，请使用桌面端或 Chrome 浏览器。");
      return;
    }
    setExporting(true);
    setExportNotice("正在录制 16 秒完整能力展示短视频 (.webm)…");
    timeRef.current = 0;
    setCurrentTime(0);
    setPlaying(true);

    try {
      const stream = canvas.captureStream(30);
      exportRef.current = stream;
      const mimeType = MediaRecorder.isTypeSupported("video/webm;codecs=vp9")
        ? "video/webm;codecs=vp9"
        : "video/webm";
      const recorder = new MediaRecorder(stream, { mimeType });
      const chunks: Blob[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      const done = new Promise<Blob>((resolve) => {
        recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
      });
      recorder.start();
      await new Promise((r) => setTimeout(r, spec.videoDurationSec * 1000));
      if (exportRef.current !== stream) return;
      if (recorder.state !== "inactive") recorder.stop();
      const blob = await done;
      if (exportRef.current !== stream) return;
      if (!blob.size) throw new Error("Empty recording");
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `WorkspaceX-${spec.slug}-demo.webm`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 3000);
      setExportNotice(`✓ 已导出短视频 WorkspaceX-${spec.slug}-demo.webm`);
    } catch {
      setExportNotice("导出短视频失败，请重试。");
    } finally {
      exportRef.current?.getTracks().forEach((track) => track.stop());
      exportRef.current = null;
      setExporting(false);
    }
  };

  return (
    <div className="space-y-3 rounded-xl border border-border bg-card p-4 shadow-sm" data-testid="model-showcase-video">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Film className="h-4 w-4 text-primary" aria-hidden />
          <h2 className="text-14 font-semibold text-foreground">{spec.videoTitle}</h2>
        </div>
        <div className="flex items-center gap-1.5">
          <Button type="button" size="sm" variant="outline" disabled={exporting} onClick={() => setPlaying((p) => !p)}>
            {playing ? <Pause className="mr-1 h-3.5 w-3.5" /> : <Play className="mr-1 h-3.5 w-3.5" />}
            {playing ? "暂停" : "播放"}
          </Button>
          <Button type="button" size="sm" variant="ghost" disabled={exporting} onClick={() => handleJumpScene(0)} title="重播">
            <RotateCcw className="h-3.5 w-3.5" />
          </Button>
          <Button type="button" size="sm" variant="outline" disabled={exporting} onClick={() => void handleExportWebm()}>
            <Download className="mr-1 h-3.5 w-3.5" />
            {exporting ? "录制中…" : "导出 .webm 短视频"}
          </Button>
        </div>
      </div>

      <div className="overflow-hidden rounded-lg border border-border/80 bg-muted">
        <canvas
          ref={canvasRef}
          width={VIDEO_W}
          height={VIDEO_H}
          className="block aspect-video w-full"
          aria-label={`${spec.name} 能力演示短视频`}
        />
      </div>

      <div className="flex items-center gap-3">
        <input
          type="range"
          disabled={exporting}
          min={0}
          max={spec.videoDurationSec}
          step={0.1}
          value={Number(currentTime.toFixed(1))}
          onChange={(e) => handleJumpScene(Number(e.target.value))}
          className="h-1.5 flex-1 cursor-pointer accent-primary"
          aria-label="短视频进度条"
        />
        <span className="font-mono text-12 text-muted-foreground">
          {currentTime.toFixed(1)}s / {spec.videoDurationSec}s
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {spec.storyboard.map((s) => (
          <button
            key={s.index}
            disabled={exporting}
            type="button"
            onClick={() => handleJumpScene(s.startSec)}
            className={
              activeScene.index === s.index
                ? "rounded-lg border border-primary bg-primary/10 px-2.5 py-2 text-left transition-colors"
                : "rounded-lg border border-border bg-muted/30 px-2.5 py-2 text-left transition-colors hover:bg-muted/60"
            }
          >
            <div className="text-11 font-semibold text-primary">{s.tag}</div>
            <div className="mt-0.5 line-clamp-1 text-12 font-medium text-foreground">{s.headline}</div>
          </button>
        ))}
      </div>

      {exportNotice && <p className="text-12 text-muted-foreground">{exportNotice}</p>}
    </div>
  );
}
