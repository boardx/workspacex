"use client";

import * as React from "react";
import {
  BookOpenCheck,
  ClipboardCheck,
  Compass,
  FolderKanban,
  MessageSquareText,
  Mic,
} from "lucide-react";

/**
 * 「继续你的工作」五类任务卡片的数据驱动可视化封面（Refs #8912）。
 *
 * 设计原则：
 *   1. 每一张任务卡片顶部拥有 16:7 微缩工作面画布（`ResourceCard` 的 `media` 槽），
 *      彻底告别纯文字白盒；同时通过 `aria-hidden="true"` 保持链接读屏文案纯净，不干扰无障碍与既有测试。
 *   2. 领域一眼可辨 + 同排绝不千篇一律：
 *      · 对话（chat）：浮动双轮 AI 对话窗 + 推理脉络波；有产出物（`artifactCount > 0`）时右侧叠出交付物文稿页；
 *      · 深度研究（research）：左侧研究简报扉页 + 右侧轨道证据图谱，圆弧闭合度与点亮节点数真实映射 `progress`（0–100%）；
 *      · 用户访谈（interview）：双端人机声学环 + 由任务 ID 确定性生成的 17 轨真实语音声纹谱 + 专家就绪节点；
 *      · 问卷（survey）：左侧结构化量表题卡 + 右侧三类确定性切换的数据分布图（横向分布条 / 纵向柱状趋势 / 环形占比卡）；
 *      · 项目 / 工作坊 / AIDT（project）：工作坊与 AIDT 渲染共创便签流画布；通用/咨询项目按任务哈希切换四类专业架构图
 *        （三栏看板 / 知识图谱拓扑 / 里程碑甘特路线图 / A3 战略矩阵），并映射真实协作者节点数。
 *   3. 100% 语义 Token 混色（`color-mix` 基于 `--brand`、`--brand-warm`、`--ai`、`--success`、`--warning`、`--card`、`--border`）：
 *      零硬编码色值，浅色温润如纸本画册、深色通透如黑曜石玻璃，高分屏无限锐利且零外部图片请求闪烁。
 */

export type WorkVisualSpec =
  | {
      readonly kind: "chat";
      readonly seed: string;
      readonly status: string;
      readonly artifactCount: number;
    }
  | {
      readonly kind: "research";
      readonly seed: string;
      readonly status: string;
      readonly progress: number;
      readonly stage: string;
    }
  | {
      readonly kind: "interview";
      readonly seed: string;
      readonly status: string;
      readonly interviewKind: "quick" | "batch";
      readonly expertCount: number;
      readonly completedExpertCount: number;
    }
  | {
      readonly kind: "survey";
      readonly seed: string;
      readonly status: string;
      readonly collecting: boolean;
    }
  | {
      readonly kind: "project";
      readonly seed: string;
      readonly projectKind: "workshop" | "general" | "aidt";
      readonly collaboratorCount: number;
      readonly tagCount: number;
    };

interface Palette {
  readonly accent: string;
  readonly secondary: string;
  readonly statusDot: string;
}

const TOKEN = {
  brand: "hsl(var(--brand))",
  warm: "hsl(var(--brand-warm))",
  ai: "hsl(var(--ai))",
  success: "hsl(var(--success))",
  warning: "hsl(var(--warning))",
  card: "hsl(var(--card))",
  bg: "hsl(var(--background))",
  muted: "hsl(var(--muted))",
  border: "hsl(var(--border))",
  fg: "hsl(var(--card-foreground))",
  mutedFg: "hsl(var(--muted-foreground))",
} as const;

function mix(a: string, pctA: number, b: string): string {
  return `color-mix(in srgb, ${a} ${String(pctA)}%, ${b})`;
}

/** 确定性 32 位哈希（SSR 与客户端结果完全一致，无随机抖动）。 */
export function hashWorkSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function resolvePalette(spec: WorkVisualSpec, hash: number): Palette {
  const variant = hash % 4;
  if (spec.kind === "chat") {
    const pairs: ReadonlyArray<readonly [string, string]> = [
      [TOKEN.ai, TOKEN.brand],
      [TOKEN.brand, TOKEN.warm],
      [mix(TOKEN.ai, 68, TOKEN.success), TOKEN.ai],
      [mix(TOKEN.brand, 60, TOKEN.ai), TOKEN.warm],
    ];
    const [accent, secondary] = pairs[variant]!;
    const statusDot =
      spec.status === "failed"
        ? TOKEN.warning
        : spec.status === "done"
          ? TOKEN.success
          : accent;
    return { accent, secondary, statusDot };
  }
  if (spec.kind === "research") {
    const pairs: ReadonlyArray<readonly [string, string]> = [
      [TOKEN.brand, TOKEN.ai],
      [TOKEN.ai, TOKEN.warm],
      [mix(TOKEN.brand, 72, TOKEN.warm), TOKEN.ai],
      [mix(TOKEN.ai, 75, TOKEN.brand), TOKEN.success],
    ];
    const [accent, secondary] = pairs[variant]!;
    const statusDot =
      spec.status === "failed"
        ? TOKEN.warning
        : spec.status === "completed"
          ? TOKEN.success
          : accent;
    return { accent, secondary, statusDot };
  }
  if (spec.kind === "interview") {
    const pairs: ReadonlyArray<readonly [string, string]> = [
      [TOKEN.success, TOKEN.ai],
      [mix(TOKEN.warm, 75, TOKEN.brand), TOKEN.brand],
      [mix(TOKEN.success, 65, TOKEN.ai), TOKEN.warm],
      [TOKEN.ai, TOKEN.success],
    ];
    const [accent, secondary] = pairs[variant]!;
    const statusDot =
      spec.status === "failed"
        ? TOKEN.warning
        : spec.status === "completed"
          ? TOKEN.success
          : accent;
    return { accent, secondary, statusDot };
  }
  if (spec.kind === "survey") {
    const pairs: ReadonlyArray<readonly [string, string]> = [
      [mix(TOKEN.ai, 62, TOKEN.success), TOKEN.warm],
      [TOKEN.success, TOKEN.ai],
      [mix(TOKEN.brand, 64, TOKEN.warm), TOKEN.ai],
      [TOKEN.ai, TOKEN.brand],
    ];
    const [accent, secondary] = pairs[variant]!;
    return {
      accent,
      secondary,
      statusDot: spec.collecting ? TOKEN.success : TOKEN.mutedFg,
    };
  }
  if (spec.projectKind === "workshop" || spec.projectKind === "aidt") {
    return {
      accent: TOKEN.brand,
      secondary: TOKEN.warm,
      statusDot: TOKEN.brand,
    };
  }
  const projectPairs: ReadonlyArray<readonly [string, string]> = [
    [TOKEN.ai, TOKEN.success],
    [mix(TOKEN.warm, 68, TOKEN.brand), TOKEN.ai],
    [TOKEN.success, TOKEN.warm],
    [mix(TOKEN.brand, 62, TOKEN.ai), TOKEN.warm],
  ];
  const [accent, secondary] = projectPairs[variant]!;
  return { accent, secondary, statusDot: accent };
}

function renderChatScene(
  spec: Extract<WorkVisualSpec, { kind: "chat" }>,
  p: Palette,
  hash: number,
): React.ReactNode {
  const hasArtifact = spec.artifactCount > 0;
  const lineW1 = 76 + (hash % 28);
  const lineW2 = 54 + ((hash >> 4) % 32);
  const lineW3 = 64 + ((hash >> 8) % 24);
  const waveShift = (hash % 5) * 3;

  return (
    <g>
      {/* 主浮动对话工作窗 */}
      <rect
        x="62"
        y="16"
        width={hasArtifact ? "148" : "196"}
        height="84"
        rx="10"
        style={{
          fill: mix(TOKEN.card, 92, p.accent),
          stroke: mix(TOKEN.border, 78, p.accent),
        }}
        strokeWidth="1"
      />
      {/* 窗口顶栏三点与状态信号 */}
      <circle cx="74" cy="27" r="2.2" style={{ fill: mix(p.accent, 55, TOKEN.border) }} />
      <circle cx="82" cy="27" r="2.2" style={{ fill: mix(p.secondary, 45, TOKEN.border) }} />
      <rect
        x="92"
        y="24.8"
        width="42"
        height="4.4"
        rx="2.2"
        style={{ fill: mix(TOKEN.mutedFg, 18, TOKEN.card) }}
      />
      <circle
        cx={hasArtifact ? "196" : "244"}
        cy="27"
        r="3"
        style={{ fill: p.statusDot }}
      />

      {/* 用户提问胶囊（右上对齐） */}
      <rect
        x={hasArtifact ? "118" : "154"}
        y="36"
        width={hasArtifact ? "78" : "90"}
        height="15"
        rx="7.5"
        style={{ fill: mix(p.accent, 18, TOKEN.card), stroke: mix(p.accent, 34, TOKEN.card) }}
        strokeWidth="0.8"
      />
      <rect
        x={hasArtifact ? "128" : "165"}
        y="41.5"
        width={hasArtifact ? "56" : "66"}
        height="4"
        rx="2"
        style={{ fill: mix(p.accent, 75, TOKEN.fg) }}
      />

      {/* AI 结构化回复卡 */}
      <circle cx="77" cy="64" r="5.5" style={{ fill: mix(p.accent, 22, TOKEN.card) }} />
      <circle cx="77" cy="64" r="2.4" style={{ fill: p.accent }} />
      <rect
        x="88"
        y="58"
        width={String(hasArtifact ? Math.min(lineW1, 106) : lineW1 + 36)}
        height="5"
        rx="2.5"
        style={{ fill: mix(TOKEN.fg, 68, TOKEN.card) }}
      />
      <rect
        x="88"
        y="67.5"
        width={String(hasArtifact ? Math.min(lineW2, 92) : lineW2 + 28)}
        height="4.5"
        rx="2.25"
        style={{ fill: mix(TOKEN.mutedFg, 40, TOKEN.card) }}
      />
      <rect
        x="88"
        y="76.5"
        width={String(hasArtifact ? Math.min(lineW3, 80) : lineW3 + 18)}
        height="4.5"
        rx="2.25"
        style={{ fill: mix(p.secondary, 42, TOKEN.card) }}
      />

      {hasArtifact ? (
        /* 右侧叠出的产出物文稿卡片（真实反映 artifactCount > 0） */
        <g transform="translate(198 22) rotate(3 34 38)">
          <rect
            x="0"
            y="0"
            width="68"
            height="76"
            rx="9"
            style={{
              fill: TOKEN.card,
              stroke: mix(p.accent, 45, TOKEN.border),
            }}
            strokeWidth="1.1"
          />
          <rect
            x="9"
            y="9"
            width="50"
            height="16"
            rx="4.5"
            style={{ fill: mix(p.accent, 18, TOKEN.card) }}
          />
          <circle cx="17" cy="17" r="3.2" style={{ fill: p.accent }} />
          <rect x="24" y="15" width="27" height="4" rx="2" style={{ fill: mix(p.accent, 80, TOKEN.fg) }} />
          <rect x="9" y="32" width="46" height="4" rx="2" style={{ fill: mix(TOKEN.fg, 55, TOKEN.card) }} />
          <rect x="9" y="40" width="38" height="3.8" rx="1.9" style={{ fill: mix(TOKEN.mutedFg, 35, TOKEN.card) }} />
          {/* 迷你指标柱 */}
          <rect x="10" y="56" width="9" height="11" rx="2" style={{ fill: mix(p.secondary, 55, TOKEN.card) }} />
          <rect x="23" y="51" width="9" height="16" rx="2" style={{ fill: mix(p.accent, 72, TOKEN.card) }} />
          <rect x="36" y="47" width="9" height="20" rx="2" style={{ fill: p.accent }} />
          <rect x="49" y="53" width="9" height="14" rx="2" style={{ fill: mix(p.secondary, 75, TOKEN.card) }} />
        </g>
      ) : (
        /* 无独立产出物时：右侧绘制优雅推理流光脉冲 */
        <path
          d={`M 196 ${String(78 - waveShift)} C 210 ${String(62 + waveShift)}, 222 ${String(88 - waveShift)}, 236 ${String(68 + waveShift)} S 250 74, 256 66`}
          fill="none"
          style={{ stroke: mix(p.accent, 65, TOKEN.card) }}
          strokeWidth="2"
          strokeLinecap="round"
        />
      )}
    </g>
  );
}

function renderResearchScene(
  spec: Extract<WorkVisualSpec, { kind: "research" }>,
  p: Palette,
  hash: number,
): React.ReactNode {
  const pct = Math.max(8, Math.min(100, spec.progress));
  const r = 27;
  const circ = 2 * Math.PI * r;
  const dash = Number(((pct / 100) * circ).toFixed(1));
  const litNodes = Math.max(1, Math.round((pct / 100) * 5));
  const nodeAngles = [-75, -10, 52, 128, 198].map((deg) => ((deg + (hash % 18)) * Math.PI) / 180);

  return (
    <g>
      {/* 左侧研究报告文稿扉页 */}
      <rect
        x="58"
        y="17"
        width="124"
        height="82"
        rx="9"
        style={{
          fill: mix(TOKEN.card, 93, p.accent),
          stroke: mix(TOKEN.border, 76, p.accent),
        }}
        strokeWidth="1"
      />
      <rect x="70" y="28" width="36" height="5" rx="2.5" style={{ fill: p.accent }} />
      <rect x="70" y="38" width="96" height="5.5" rx="2.75" style={{ fill: mix(TOKEN.fg, 72, TOKEN.card) }} />
      <rect x="70" y="47.5" width="78" height="4.5" rx="2.25" style={{ fill: mix(TOKEN.mutedFg, 42, TOKEN.card) }} />

      {/* 引用证据高亮块 */}
      <rect
        x="70"
        y="59"
        width="100"
        height="28"
        rx="6"
        style={{ fill: mix(p.accent, 12, TOKEN.card), stroke: mix(p.accent, 28, TOKEN.card) }}
        strokeWidth="0.8"
      />
      <rect x="76" y="65" width="2.8" height="16" rx="1.4" style={{ fill: p.accent }} />
      <rect x="84" y="66.5" width="76" height="4" rx="2" style={{ fill: mix(TOKEN.fg, 58, TOKEN.card) }} />
      <rect x="84" y="74.5" width="58" height="3.8" rx="1.9" style={{ fill: mix(p.secondary, 62, TOKEN.card) }} />

      {/* 连接线：证据图谱 → 研究报告 */}
      <path
        d="M 182 58 C 194 58, 198 58, 208 58"
        fill="none"
        strokeDasharray="2.5 2.5"
        style={{ stroke: mix(p.accent, 55, TOKEN.border) }}
        strokeWidth="1.2"
      />

      {/* 右侧轨道证据图谱与真实进度圆弧 */}
      <g transform="translate(238 58)">
        <circle
          cx="0"
          cy="0"
          r="35"
          fill="none"
          strokeDasharray="2 4"
          style={{ stroke: mix(TOKEN.border, 70, p.accent) }}
          strokeWidth="0.9"
        />
        <circle
          cx="0"
          cy="0"
          r={String(r)}
          fill="none"
          style={{ stroke: mix(TOKEN.border, 65, TOKEN.card) }}
          strokeWidth="4"
        />
        <circle
          cx="0"
          cy="0"
          r={String(r)}
          fill="none"
          transform="rotate(-90)"
          strokeDasharray={`${String(dash)} ${String(Number(circ.toFixed(1)))}`}
          strokeLinecap="round"
          style={{ stroke: spec.status === "failed" ? TOKEN.warning : p.accent }}
          strokeWidth="4"
        />
        <circle cx="0" cy="0" r="11" style={{ fill: mix(p.accent, 18, TOKEN.card) }} />
        <circle cx="0" cy="0" r="4.8" style={{ fill: p.statusDot }} />

        {nodeAngles.map((rad, idx) => {
          const nx = Number((Math.cos(rad) * 35).toFixed(1));
          const ny = Number((Math.sin(rad) * 35).toFixed(1));
          const active = idx < litNodes;
          return (
            <circle
              key={idx}
              cx={nx}
              cy={ny}
              r={active ? "3.4" : "2.4"}
              style={{
                fill: active ? (idx % 2 === 0 ? p.accent : p.secondary) : mix(TOKEN.border, 80, TOKEN.card),
                stroke: TOKEN.card,
              }}
              strokeWidth="1"
            />
          );
        })}
      </g>
    </g>
  );
}

function renderInterviewScene(
  spec: Extract<WorkVisualSpec, { kind: "interview" }>,
  p: Palette,
  hash: number,
): React.ReactNode {
  const barCount = 17;
  const expertReady = spec.completedExpertCount > 0 || spec.status === "completed";

  return (
    <g>
      {/* 居中声学波形工作室面板 */}
      <rect
        x="58"
        y="19"
        width="214"
        height="78"
        rx="11"
        style={{
          fill: mix(TOKEN.card, 92, p.accent),
          stroke: mix(TOKEN.border, 76, p.accent),
        }}
        strokeWidth="1"
      />

      {/* 左侧访谈主持声波环 */}
      <circle
        cx="84"
        cy="58"
        r="16"
        style={{ fill: mix(p.accent, 14, TOKEN.card), stroke: mix(p.accent, 38, TOKEN.card) }}
        strokeWidth="1"
      />
      <circle cx="84" cy="55" r="4.2" style={{ fill: p.accent }} />
      <path
        d="M 76.5 66 C 78.5 61.5, 89.5 61.5, 91.5 66"
        fill="none"
        style={{ stroke: p.accent }}
        strokeWidth="1.8"
        strokeLinecap="round"
      />

      {/* 中央 17 轨确定性有机语音声纹谱 */}
      {Array.from({ length: barCount }, (_, i) => {
        const centerFactor = 1 - Math.abs(i - (barCount - 1) / 2) / ((barCount + 1) / 2);
        const mod = ((hash >> (i % 13)) & 7) / 7;
        const h = Math.round(10 + centerFactor * 28 + mod * 14);
        const x = 112 + i * 6.8;
        const y = 58 - h / 2;
        const highlighted = i % 3 === 0 || centerFactor > 0.62;
        return (
          <rect
            key={i}
            x={x.toFixed(1)}
            y={y.toFixed(1)}
            width="3.6"
            height={String(h)}
            rx="1.8"
            style={{
              fill: highlighted
                ? mix(p.accent, 82, p.secondary)
                : mix(p.accent, 32, TOKEN.border),
            }}
          />
        );
      })}

      {/* 右侧受访专家节点（真实反映专家完成态） */}
      <circle
        cx="246"
        cy="58"
        r="16"
        strokeDasharray={expertReady ? undefined : "2.5 2.5"}
        style={{
          fill: expertReady ? mix(p.secondary, 16, TOKEN.card) : mix(TOKEN.muted, 70, TOKEN.card),
          stroke: expertReady ? mix(p.secondary, 52, TOKEN.card) : mix(TOKEN.mutedFg, 42, TOKEN.border),
        }}
        strokeWidth="1.1"
      />
      <circle
        cx="246"
        cy="55"
        r="4.2"
        style={{ fill: expertReady ? p.secondary : mix(TOKEN.mutedFg, 55, TOKEN.card) }}
      />
      <path
        d="M 238.5 66 C 240.5 61.5, 251.5 61.5, 253.5 66"
        fill="none"
        style={{ stroke: expertReady ? p.secondary : mix(TOKEN.mutedFg, 55, TOKEN.card) }}
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <circle cx="258" cy="45" r="3.4" style={{ fill: p.statusDot, stroke: TOKEN.card }} strokeWidth="1" />
    </g>
  );
}

function renderSurveyScene(
  spec: Extract<WorkVisualSpec, { kind: "survey" }>,
  p: Palette,
  hash: number,
): React.ReactNode {
  const chartMode = ((hash >>> 5) ^ (hash >>> 11)) % 3;
  const b1 = 36 + (hash % 34);
  const b2 = 52 + ((hash >> 3) % 30);
  const b3 = 26 + ((hash >> 6) % 42);
  const b4 = 44 + ((hash >> 9) % 34);

  return (
    <g>
      {/* 左卡：结构化问卷量表 */}
      <rect
        x="58"
        y="20"
        width="98"
        height="76"
        rx="9"
        style={{
          fill: mix(TOKEN.card, 94, p.accent),
          stroke: mix(TOKEN.border, 78, p.accent),
        }}
        strokeWidth="1"
      />
      {[0, 1, 2].map((row) => {
        const ry = 35 + row * 19;
        const checked = row === hash % 3;
        return (
          <g key={row}>
            <circle
              cx="73"
              cy={ry}
              r="4.5"
              style={{
                fill: checked ? mix(p.accent, 20, TOKEN.card) : "none",
                stroke: checked ? p.accent : mix(TOKEN.mutedFg, 42, TOKEN.border),
              }}
              strokeWidth="1.2"
            />
            {checked ? <circle cx="73" cy={ry} r="2.1" style={{ fill: p.accent }} /> : null}
            <rect
              x="84"
              y={ry - 2.2}
              width={String(56 - row * 7)}
              height="4.4"
              rx="2.2"
              style={{ fill: checked ? mix(TOKEN.fg, 68, TOKEN.card) : mix(TOKEN.mutedFg, 36, TOKEN.card) }}
            />
          </g>
        );
      })}

      {/* 右卡：实时样本分布可视化（按哈希切换 3 种专业统计图式，同排问卷不重样） */}
      <rect
        x="166"
        y="16"
        width="108"
        height="84"
        rx="10"
        style={{
          fill: TOKEN.card,
          stroke: mix(p.accent, spec.collecting ? 42 : 22, TOKEN.border),
        }}
        strokeWidth="1.05"
      />
      <circle cx="259" cy="27" r="3" style={{ fill: p.statusDot }} />
      <rect x="178" y="25" width="38" height="4.2" rx="2.1" style={{ fill: mix(TOKEN.fg, 58, TOKEN.card) }} />

      {chartMode === 0 ? (
        /* 图式 0：横向分布进度条 */
        <g>
          {[b2, b1, b4, b3].map((w, idx) => (
            <g key={idx} transform={`translate(178 ${String(39 + idx * 13)})`}>
              <rect x="0" y="0" width="82" height="6" rx="3" style={{ fill: mix(TOKEN.muted, 80, TOKEN.card) }} />
              <rect
                x="0"
                y="0"
                width={String(Math.min(80, w))}
                height="6"
                rx="3"
                style={{ fill: idx === 0 ? p.accent : mix(p.accent, 58 - idx * 10, p.secondary) }}
              />
            </g>
          ))}
        </g>
      ) : chartMode === 1 ? (
        /* 图式 1：纵向分群柱状图 + 拟合折线 */
        <g>
          {[b1, b2, b3, b4, 58].map((v, idx) => {
            const bh = Math.round(14 + (v / 90) * 34);
            const bx = 180 + idx * 16;
            const by = 88 - bh;
            return (
              <rect
                key={idx}
                x={bx}
                y={by}
                width="10"
                height={bh}
                rx="3"
                style={{ fill: idx === 1 || idx === 4 ? p.accent : mix(p.accent, 42, p.secondary) }}
              />
            );
          })}
          <path
            d="M 185 68 L 201 52 L 217 63 L 233 49 L 249 43"
            fill="none"
            style={{ stroke: p.secondary }}
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      ) : (
        /* 图式 2：环形占比图 + 分项图例 */
        <g>
          <circle
            cx="198"
            cy="62"
            r="18"
            fill="none"
            style={{ stroke: mix(p.secondary, 35, TOKEN.muted) }}
            strokeWidth="6"
          />
          <circle
            cx="198"
            cy="62"
            r="18"
            fill="none"
            transform="rotate(-90 198 62)"
            strokeDasharray="74 114"
            strokeLinecap="round"
            style={{ stroke: p.accent }}
            strokeWidth="6"
          />
          <rect x="226" y="47" width="34" height="4.5" rx="2.25" style={{ fill: p.accent }} />
          <rect x="226" y="58" width="28" height="4.5" rx="2.25" style={{ fill: mix(p.secondary, 70, TOKEN.card) }} />
          <rect x="226" y="69" width="22" height="4.5" rx="2.25" style={{ fill: mix(TOKEN.mutedFg, 38, TOKEN.card) }} />
        </g>
      )}
    </g>
  );
}

function renderProjectScene(
  spec: Extract<WorkVisualSpec, { kind: "project" }>,
  p: Palette,
  hash: number,
): React.ReactNode {
  if (spec.projectKind === "workshop" || spec.projectKind === "aidt") {
    /* 共创工作坊 / AIDT 七步空间白板微缩画布 */
    return (
      <g>
        <rect
          x="56"
          y="16"
          width="218"
          height="84"
          rx="10"
          style={{
            fill: mix(TOKEN.card, 92, p.secondary),
            stroke: mix(p.accent, 35, TOKEN.border),
          }}
          strokeWidth="1"
        />
        {/* 三组共创便签簇 */}
        <rect x="68" y="28" width="46" height="32" rx="6" style={{ fill: mix(p.secondary, 26, TOKEN.card), stroke: mix(p.secondary, 55, TOKEN.card) }} strokeWidth="0.9" />
        <rect x="74" y="35" width="32" height="4" rx="2" style={{ fill: mix(TOKEN.fg, 65, TOKEN.card) }} />
        <rect x="74" y="43" width="24" height="3.5" rx="1.75" style={{ fill: mix(TOKEN.mutedFg, 42, TOKEN.card) }} />

        <rect x="138" y="24" width="52" height="36" rx="6" style={{ fill: mix(p.accent, 18, TOKEN.card), stroke: mix(p.accent, 46, TOKEN.card) }} strokeWidth="0.9" />
        <rect x="145" y="32" width="36" height="4" rx="2" style={{ fill: p.accent }} />
        <rect x="145" y="40" width="28" height="3.5" rx="1.75" style={{ fill: mix(TOKEN.fg, 55, TOKEN.card) }} />

        <rect x="210" y="44" width="50" height="40" rx="6" style={{ fill: mix(TOKEN.ai, 16, TOKEN.card), stroke: mix(TOKEN.ai, 42, TOKEN.card) }} strokeWidth="0.9" />
        <rect x="217" y="53" width="34" height="4" rx="2" style={{ fill: TOKEN.ai }} />
        <rect x="217" y="61" width="26" height="3.5" rx="1.75" style={{ fill: mix(TOKEN.mutedFg, 42, TOKEN.card) }} />

        {/* 流程演进连接曲线 */}
        <path
          d="M 114 44 C 125 44, 127 40, 138 40 M 190 42 C 200 42, 202 62, 210 62"
          fill="none"
          style={{ stroke: p.accent }}
          strokeWidth="1.5"
          strokeLinecap="round"
        />
        <circle cx="96" cy="76" r="6" style={{ fill: mix(p.accent, 22, TOKEN.card), stroke: p.accent }} strokeWidth="1" />
        <circle cx="114" cy="76" r="6" style={{ fill: mix(p.secondary, 26, TOKEN.card), stroke: p.secondary }} strokeWidth="1" />
        <rect x="128" y="73.5" width="56" height="5" rx="2.5" style={{ fill: mix(TOKEN.mutedFg, 32, TOKEN.card) }} />
      </g>
    );
  }

  /* 通用项目 / AI 转型咨询项目：按哈希确定性切换 4 类专业架构画布，同排 4 个项目各具辨识度 */
  const topology = ((hash >>> 4) ^ (hash >>> 9)) % 4;
  const collabDots = Math.min(Math.max(spec.collaboratorCount, 1), 4);

  return (
    <g>
      <rect
        x="56"
        y="16"
        width="218"
        height="84"
        rx="10"
        style={{
          fill: mix(TOKEN.card, 93, p.accent),
          stroke: mix(TOKEN.border, 76, p.accent),
        }}
        strokeWidth="1"
      />
      {/* 顶栏项目骨架 + 真实协作者在场圆点 */}
      <rect x="68" y="25" width="44" height="4.5" rx="2.25" style={{ fill: p.accent }} />
      {Array.from({ length: collabDots }, (_, idx) => (
        <circle
          key={idx}
          cx={258 - idx * 8}
          cy="27.2"
          r="3.2"
          style={{
            fill: idx === 0 ? p.accent : mix(p.secondary, 70, TOKEN.card),
            stroke: TOKEN.card,
          }}
          strokeWidth="1"
        />
      ))}

      {topology === 0 ? (
        /* 拓扑 0：三栏战略看板（Kanban Swimlanes） */
        <g>
          {[0, 1, 2].map((col) => {
            const cx = 68 + col * 66;
            return (
              <g key={col}>
                <rect
                  x={cx}
                  y="37"
                  width="58"
                  height="53"
                  rx="6"
                  style={{ fill: mix(TOKEN.muted, 62, TOKEN.card) }}
                />
                <rect
                  x={cx + 5}
                  y="43"
                  width="48"
                  height="17"
                  rx="4"
                  style={{
                    fill: TOKEN.card,
                    stroke: col === 1 ? mix(p.accent, 48, TOKEN.border) : mix(TOKEN.border, 75, TOKEN.card),
                  }}
                  strokeWidth="0.9"
                />
                <rect
                  x={cx + 10}
                  y="49.5"
                  width={String(32 - col * 4)}
                  height="3.8"
                  rx="1.9"
                  style={{ fill: col === 1 ? p.accent : mix(TOKEN.fg, 58, TOKEN.card) }}
                />
                {col !== 2 ? (
                  <rect
                    x={cx + 5}
                    y="65"
                    width="48"
                    height="17"
                    rx="4"
                    style={{ fill: TOKEN.card }}
                  />
                ) : null}
              </g>
            );
          })}
        </g>
      ) : topology === 1 ? (
        /* 拓扑 1：项目大脑知识图谱（Hub-and-Spoke Knowledge Graph） */
        <g>
          {[
            [86, 48],
            [88, 78],
            [236, 46],
            [234, 78],
          ].map(([nx, ny], idx) => (
            <g key={idx}>
              <line
                x1="165"
                y1="62"
                x2={nx}
                y2={ny}
                style={{ stroke: mix(p.accent, 42, TOKEN.border) }}
                strokeWidth="1.2"
              />
              <rect
                x={nx! - 18}
                y={ny! - 9}
                width="36"
                height="18"
                rx="5"
                style={{
                  fill: TOKEN.card,
                  stroke: mix(idx % 2 === 0 ? p.accent : p.secondary, 46, TOKEN.border),
                }}
                strokeWidth="0.95"
              />
              <rect
                x={nx! - 11}
                y={ny! - 2}
                width="22"
                height="3.8"
                rx="1.9"
                style={{ fill: idx % 2 === 0 ? p.accent : mix(TOKEN.fg, 58, TOKEN.card) }}
              />
            </g>
          ))}
          <circle cx="165" cy="62" r="16" style={{ fill: mix(p.accent, 18, TOKEN.card), stroke: p.accent }} strokeWidth="1.2" />
          <circle cx="165" cy="62" r="6" style={{ fill: p.accent }} />
        </g>
      ) : topology === 2 ? (
        /* 拓扑 2：里程碑路线图（Executive Roadmap Gantt） */
        <g>
          {[0, 1, 2].map((row) => {
            const ry = 42 + row * 16;
            const sx = 76 + row * 34;
            const bw = 72 - row * 8;
            return (
              <g key={row}>
                <line x1="68" y1={ry + 4} x2="260" y2={ry + 4} style={{ stroke: mix(TOKEN.border, 55, TOKEN.card) }} strokeWidth="0.8" />
                <rect
                  x={sx}
                  y={ry}
                  width={bw}
                  height="8.5"
                  rx="4.25"
                  style={{ fill: row === 1 ? p.accent : mix(p.accent, 52, p.secondary) }}
                />
              </g>
            );
          })}
          <rect x="196" y="38" width="1.5" height="52" style={{ fill: p.secondary }} />
          <circle cx="196.75" cy="38" r="3" style={{ fill: p.secondary }} />
        </g>
      ) : (
        /* 拓扑 3：A3 咨询诊断矩阵（2×2 Consulting Synthesis Bento） */
        <g>
          <rect x="68" y="38" width="92" height="50" rx="6" style={{ fill: mix(p.accent, 12, TOKEN.card), stroke: mix(p.accent, 34, TOKEN.card) }} strokeWidth="0.9" />
          <path
            d="M 78 74 L 96 62 L 112 67 L 132 50 L 148 46"
            fill="none"
            style={{ stroke: p.accent }}
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="148" cy="46" r="3" style={{ fill: p.accent }} />
          <rect x="168" y="38" width="94" height="22" rx="5.5" style={{ fill: TOKEN.card, stroke: mix(TOKEN.border, 78, TOKEN.card) }} strokeWidth="0.9" />
          <rect x="176" y="47" width="54" height="4" rx="2" style={{ fill: mix(TOKEN.fg, 62, TOKEN.card) }} />
          <rect x="168" y="66" width="94" height="22" rx="5.5" style={{ fill: TOKEN.card, stroke: mix(p.secondary, 44, TOKEN.border) }} strokeWidth="0.9" />
          <rect x="176" y="75" width="42" height="4" rx="2" style={{ fill: p.secondary }} />
        </g>
      )}
    </g>
  );
}

function CategoryGlyph({ spec, color }: { spec: WorkVisualSpec; color: string }) {
  const props = { "aria-hidden": true as const, className: "h-3.5 w-3.5", style: { color } };
  if (spec.kind === "chat") return <MessageSquareText {...props} />;
  if (spec.kind === "research") return <BookOpenCheck {...props} />;
  if (spec.kind === "interview") return <Mic {...props} />;
  if (spec.kind === "survey") return <ClipboardCheck {...props} />;
  if (spec.projectKind === "workshop" || spec.projectKind === "aidt") return <Compass {...props} />;
  return <FolderKanban {...props} />;
}

export function WorkCardVisual({ spec }: { readonly spec: WorkVisualSpec }): JSX.Element {
  const uid = React.useId().replace(/:/g, "");
  const hash = hashWorkSeed(`${spec.kind}:${spec.seed}`);
  const palette = resolvePalette(spec, hash);
  const bgGradId = `wsx-wcv-bg-${uid}`;
  const glowGradId = `wsx-wcv-glow-${uid}`;
  const gridPatId = `wsx-wcv-grid-${uid}`;

  return (
    <div
      aria-hidden="true"
      data-testid="home-work-card-cover"
      data-work-visual={spec.kind}
      className="relative h-28 w-full overflow-hidden select-none bg-muted/35"
    >
      <svg
        viewBox="0 0 320 116"
        preserveAspectRatio="xMidYMid slice"
        className="h-full w-full transition-transform duration-slow motion-safe:group-hover:scale-105"
      >
        <defs>
          <linearGradient id={bgGradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" style={{ stopColor: mix(palette.accent, 10, TOKEN.bg) }} />
            <stop offset="52%" style={{ stopColor: mix(TOKEN.muted, 45, TOKEN.card) }} />
            <stop offset="100%" style={{ stopColor: mix(palette.secondary, 12, TOKEN.bg) }} />
          </linearGradient>
          <radialGradient id={glowGradId} cx="78%" cy="22%" r="68%">
            <stop offset="0%" style={{ stopColor: palette.accent, stopOpacity: 0.16 }} />
            <stop offset="60%" style={{ stopColor: palette.secondary, stopOpacity: 0.06 }} />
            <stop offset="100%" style={{ stopColor: palette.secondary, stopOpacity: 0 }} />
          </radialGradient>
          <pattern id={gridPatId} width="18" height="18" patternUnits="userSpaceOnUse">
            <circle cx="2" cy="2" r="0.75" style={{ fill: mix(TOKEN.mutedFg, 22, TOKEN.card) }} />
          </pattern>
        </defs>

        <rect width="320" height="116" fill={`url(#${bgGradId})`} />
        <rect width="320" height="116" fill={`url(#${gridPatId})`} />
        <rect width="320" height="116" fill={`url(#${glowGradId})`} />

        {spec.kind === "chat"
          ? renderChatScene(spec, palette, hash)
          : spec.kind === "research"
            ? renderResearchScene(spec, palette, hash)
            : spec.kind === "interview"
              ? renderInterviewScene(spec, palette, hash)
              : spec.kind === "survey"
                ? renderSurveyScene(spec, palette, hash)
                : renderProjectScene(spec, palette, hash)}
      </svg>

      {/* 左上角毛玻璃领域徽章（仅图标，避免重复下方可读类别文本） */}
      <span className="pointer-events-none absolute left-3 top-2.5 inline-flex h-6 w-6 items-center justify-center rounded-control border border-border/70 bg-card/85 shadow-sm backdrop-blur-md">
        <CategoryGlyph spec={spec} color={palette.accent} />
      </span>
    </div>
  );
}
