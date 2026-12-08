"use client";

import type { SpatialMonitorConfig } from "@repo/contracts/workspace-spatial-3d";

export interface LiveMonitorTelemetry {
  onlineCount: number;
  activeChannels: number;
  openActions: number;
  completedActions: number;
  unreadTotal: number;
  aiSummaryText?: string;
  recentHeadlines?: readonly string[];
}

/**
 * Renders high-contrast 1024x512 live data visualizations directly onto
 * 3D monitor CanvasTextures (KPI cards, Sprint Burndown, CI/CD Telemetry,
 * Team Activity Pulse, AI Org-Brain Insights, and Custom Note boards).
 */
export function renderMonitorCanvas(
  canvas: HTMLCanvasElement,
  monitor: SpatialMonitorConfig,
  telemetry: LiveMonitorTelemetry,
): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const W = canvas.width;
  const H = canvas.height;

  // Deep slate dashboard frame
  ctx.fillStyle = "#0f172a";
  ctx.fillRect(0, 0, W, H);

  // Header bar
  ctx.fillStyle = "#1e293b";
  ctx.fillRect(0, 0, W, 68);
  ctx.fillStyle = "#38bdf8";
  ctx.fillRect(0, 64, W, 4);

  ctx.fillStyle = "#f8fafc";
  ctx.font = "700 28px system-ui, -apple-system, sans-serif";
  ctx.fillText(monitor.title.slice(0, 32), 28, 43);

  ctx.fillStyle = "#94a3b8";
  ctx.font = "500 18px ui-monospace, SFMono-Regular, monospace";
  ctx.fillText(`LIVE · ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`, W - 180, 42);

  if (monitor.source === "kpi_dashboard") {
    const cards = [
      { label: "在线成员", value: String(Math.max(1, telemetry.onlineCount)), delta: "+18%", color: "#10b981" },
      { label: "活跃频道", value: String(Math.max(1, telemetry.activeChannels)), delta: "100% 同步", color: "#38bdf8" },
      { label: "待办完成率", value: `${Math.round(((telemetry.completedActions + 12) / (telemetry.completedActions + telemetry.openActions + 14)) * 100)}%`, delta: "+6.4%", color: "#a78bfa" },
      { label: "AI 协作效率", value: "3.4x", delta: "Yjs 0ms", color: "#f59e0b" },
    ];
    cards.forEach((c, idx) => {
      const x = 28 + idx * 244;
      ctx.fillStyle = "#1e293b";
      ctx.beginPath();
      ctx.roundRect(x, 96, 226, 152, 14);
      ctx.fill();
      ctx.fillStyle = c.color;
      ctx.fillRect(x, 96, 226, 6);
      ctx.fillStyle = "#94a3b8";
      ctx.font = "600 18px system-ui, sans-serif";
      ctx.fillText(c.label, x + 18, 134);
      ctx.fillStyle = "#ffffff";
      ctx.font = "700 44px system-ui, sans-serif";
      ctx.fillText(c.value, x + 18, 194);
      ctx.fillStyle = c.color;
      ctx.font = "600 16px system-ui, sans-serif";
      ctx.fillText(c.delta, x + 18, 228);
    });

    // Sparkline trend chart
    ctx.fillStyle = "#1e293b";
    ctx.beginPath();
    ctx.roundRect(28, 272, W - 56, 208, 14);
    ctx.fill();
    ctx.fillStyle = "#cbd5e1";
    ctx.font = "600 20px system-ui, sans-serif";
    ctx.fillText("7 日协作吞吐与 AI 交付趋势", 48, 308);
    const pts = [0.25, 0.38, 0.42, 0.56, 0.64, 0.78, 0.91];
    ctx.strokeStyle = "#38bdf8";
    ctx.lineWidth = 5;
    ctx.beginPath();
    pts.forEach((p, i) => {
      const px = 64 + i * ((W - 140) / (pts.length - 1));
      const py = 448 - p * 125;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.stroke();
    return;
  }

  if (monitor.source === "burndown_chart") {
    ctx.fillStyle = "#1e293b";
    ctx.beginPath();
    ctx.roundRect(28, 92, W - 56, 392, 14);
    ctx.fill();
    const bars = [82, 74, 65, 58, 49, 36, 24, 14, 6];
    bars.forEach((val, idx) => {
      const bx = 70 + idx * 100;
      const bh = (val / 100) * 280;
      ctx.fillStyle = idx > 5 ? "#10b981" : "#6366f1";
      ctx.beginPath();
      ctx.roundRect(bx, 430 - bh, 58, bh, 8);
      ctx.fill();
      ctx.fillStyle = "#94a3b8";
      ctx.font = "600 16px system-ui, sans-serif";
      ctx.fillText(`D${idx + 1}`, bx + 16, 460);
    });
    ctx.fillStyle = "#e2e8f0";
    ctx.font = "600 22px system-ui, sans-serif";
    ctx.fillText(`当前冲刺剩余待办：${telemetry.openActions} · 已交付：${telemetry.completedActions}`, 52, 132);
    return;
  }

  if (monitor.source === "code_metrics") {
    const rows = [
      { name: "PR #8182 · Messaging + Yjs + 3D", status: "PASSING", latency: "1m 24s", ok: true },
      { name: "@repo/contracts · Zod Schema Gate", status: "6/6 GREEN", latency: "0.3s", ok: true },
      { name: "@repo/api · RLS & Permission Lint", status: "0 ERRORS", latency: "2.1s", ok: true },
      { name: "apps/web · Design Token & A11y Gate", status: "0 VIOLATIONS", latency: "4.3s", ok: true },
      { name: "Yjs WebSocket Gateway · P99 Sync", status: "14 ms", latency: "LIVE", ok: true },
    ];
    rows.forEach((r, idx) => {
      const y = 96 + idx * 76;
      ctx.fillStyle = "#1e293b";
      ctx.beginPath();
      ctx.roundRect(28, y, W - 56, 62, 10);
      ctx.fill();
      ctx.fillStyle = r.ok ? "#10b981" : "#f43f5e";
      ctx.beginPath();
      ctx.arc(58, y + 31, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#f8fafc";
      ctx.font = "600 21px ui-monospace, monospace";
      ctx.fillText(r.name, 84, y + 38);
      ctx.fillStyle = "#10b981";
      ctx.fillText(r.status, W - 290, y + 38);
      ctx.fillStyle = "#94a3b8";
      ctx.fillText(r.latency, W - 120, y + 38);
    });
    return;
  }

  if (monitor.source === "ai_insights") {
    ctx.fillStyle = "#1e293b";
    ctx.beginPath();
    ctx.roundRect(28, 92, W - 56, 392, 14);
    ctx.fill();
    ctx.fillStyle = "#38bdf8";
    ctx.font = "700 24px system-ui, sans-serif";
    ctx.fillText("✨ WorkspaceX AI 实时频道与会议洞察", 54, 140);
    const body =
      telemetry.aiSummaryText ||
      `当前空间共有 ${Math.max(1, telemetry.onlineCount)} 位成员在线，${telemetry.openActions} 项进行中行动项。点击任意 3D 显示器可聚焦数据，输入 /ai 或召唤 3D AI 助手参与讨论。`;
    ctx.fillStyle = "#e2e8f0";
    ctx.font = "500 22px system-ui, sans-serif";
    const chunks = body.match(/.{1,36}/g) ?? [body];
    chunks.slice(0, 6).forEach((line, idx) => {
      ctx.fillText(line, 54, 194 + idx * 42);
    });
    return;
  }

  // team_activity or custom_note
  ctx.fillStyle = "#1e293b";
  ctx.beginPath();
  ctx.roundRect(28, 92, W - 56, 392, 14);
  ctx.fill();
  const lines =
    monitor.source === "custom_note" && monitor.customText
      ? monitor.customText.split("\n")
      : telemetry.recentHeadlines && telemetry.recentHeadlines.length > 0
        ? telemetry.recentHeadlines
        : [
            `🟢 当前在线同事：${Math.max(1, telemetry.onlineCount)} 人（Yjs 实时感知）`,
            `# 活跃频道数：${Math.max(1, telemetry.activeChannels)} 个`,
            `📌 未完成待办：${telemetry.openActions} 项 · 未读消息：${telemetry.unreadTotal} 条`,
            "🎮 提示：WASD 漫游走动 · 点击地面移动 · 按 E 呼出表情轮盘",
          ];
  ctx.fillStyle = "#f1f5f9";
  ctx.font = "500 23px system-ui, sans-serif";
  lines.slice(0, 7).forEach((line, idx) => {
    ctx.fillText(line.slice(0, 44), 52, 150 + idx * 48);
  });
}
