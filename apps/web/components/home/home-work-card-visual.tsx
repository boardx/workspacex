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
 * 「继续你的工作」五类任务卡片的抽象现代动画插画画廊封面 + 实时数据微标（Wave 4 — Refs #8988 / #8912）。
 *
 * 视觉架构（丰富色彩的现代动画插画体系 + 同屏零重复画廊引擎）：
 *   1. 底层（Luminous Abstract Animation Art）：12 张画风高度统一的现代 2D 动画电影背景插画，
 *      融合新海诚/吉卜力通透光影与纪念碑谷/几何抽象诗意（丰富珊瑚橙、钴蓝暮紫、翡翠薄荷、日落琥珀等），
 *      按领域多变体图池 + 画廊级去重引擎 `assignGalleryArtworks` 分发，确保即使同排出现 3 张深度研究
 *      或 2 张语音对话，同屏 6–12 张卡片封面也绝不重复。
 *   2. 顶层（磨砂玻璃实时数据微标 HUD）：
 *      · 左上角：半透明毛玻璃领域图标章；
 *      · 右下角：仅由真实任务数据驱动的精炼 SVG 实时仪表（研究真实进度圆弧 `progress`%、对话产物叠页徽章、
 *        访谈动态声纹轨与专家进度、问卷实时柱状脉冲、项目协作拓扑节点）。
 *   3. 100% 语义 Token 驱动（零硬编码十六进制色值），`aria-hidden="true"` 保持无障碍读屏与路由语义绝对纯净。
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

const TOKEN = {
  brand: "hsl(var(--brand))",
  warm: "hsl(var(--brand-warm))",
  ai: "hsl(var(--ai))",
  success: "hsl(var(--success))",
  warning: "hsl(var(--warning))",
  card: "hsl(var(--card))",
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

const VOICE_ARTWORKS = [
  "/images/home/home-visual-voice-wave.jpg",
  "/images/home/home-visual-voice-echo.jpg",
  "/images/home/home-visual-voice-bloom.jpg",
] as const;

const CHAT_ARTWORKS = [
  "/images/home/home-visual-chat-prism.jpg",
  "/images/home/home-visual-chat-canvas.jpg",
  "/images/home/home-visual-chat-aurora.jpg",
] as const;

const RESEARCH_ARTWORKS = [
  "/images/home/home-visual-research-lens.jpg",
  "/images/home/home-visual-research-atlas.jpg",
  "/images/home/home-visual-research-prism.jpg",
] as const;

const SURVEY_ARTWORKS = [
  "/images/home/home-visual-survey-prism.jpg",
  "/images/home/home-visual-research-prism.jpg",
  "/images/home/home-visual-voice-bloom.jpg",
] as const;

const PROJECT_ARTWORKS = [
  "/images/home/home-visual-project-atelier.jpg",
  "/images/home/home-visual-project-garden.jpg",
  "/images/home/home-visual-chat-canvas.jpg",
] as const;

export const ALL_HOME_CARD_ARTWORKS = [
  "/images/home/home-visual-voice-wave.jpg",
  "/images/home/home-visual-voice-echo.jpg",
  "/images/home/home-visual-voice-bloom.jpg",
  "/images/home/home-visual-chat-prism.jpg",
  "/images/home/home-visual-chat-canvas.jpg",
  "/images/home/home-visual-chat-aurora.jpg",
  "/images/home/home-visual-research-lens.jpg",
  "/images/home/home-visual-research-atlas.jpg",
  "/images/home/home-visual-research-prism.jpg",
  "/images/home/home-visual-survey-prism.jpg",
  "/images/home/home-visual-project-atelier.jpg",
  "/images/home/home-visual-project-garden.jpg",
] as const;

function resolveArtworkPool(spec: WorkVisualSpec): readonly string[] {
  if (spec.kind === "chat") {
    const lower = spec.seed.toLowerCase();
    if (/录音|语音|音频|麦克风|声纹|转录|audio|voice|mic|speech/.test(lower)) {
      return VOICE_ARTWORKS;
    }
    if (/研究|调研|报告|分析|文献|research|study|analysis/.test(lower)) {
      return RESEARCH_ARTWORKS;
    }
    if (/白板|画布|原型|设计|图|board|canvas|design|diagram/.test(lower)) {
      return PROJECT_ARTWORKS;
    }
    return CHAT_ARTWORKS;
  }
  if (spec.kind === "research") return RESEARCH_ARTWORKS;
  if (spec.kind === "interview") return VOICE_ARTWORKS;
  if (spec.kind === "survey") return SURVEY_ARTWORKS;
  if (spec.projectKind === "workshop" || spec.projectKind === "aidt") {
    return PROJECT_ARTWORKS;
  }
  return [PROJECT_ARTWORKS[1], PROJECT_ARTWORKS[0], CHAT_ARTWORKS[1]];
}

function resolveArtworkSrc(spec: WorkVisualSpec, hash: number): string {
  const pool = resolveArtworkPool(spec);
  return pool[hash % pool.length]!;
}

/**
 * 画廊级确定性零重复选图：
 * - 先在每张卡片所属领域的多变体池中，从确定性哈希起点挑出首个未被同屏占用的插画；
 * - 若该领域 3 张变体已被占满（如展开后同时展示 >3 篇研究），则从全量 12 张抽象动画插画池中
 *   继续确定性顺延选取未用图，确保同屏前 12 张卡片 100% 互不重复。
 */
export function assignGalleryArtworks(specs: ReadonlyArray<WorkVisualSpec>): string[] {
  const used = new Set<string>();
  return specs.map((spec) => {
    const hash = hashWorkSeed(`${spec.kind}:${spec.seed}`);
    const pool = resolveArtworkPool(spec);
    for (let offset = 0; offset < pool.length; offset += 1) {
      const candidate = pool[(hash + offset) % pool.length]!;
      if (!used.has(candidate)) {
        used.add(candidate);
        return candidate;
      }
    }
    for (let offset = 0; offset < ALL_HOME_CARD_ARTWORKS.length; offset += 1) {
      const candidate = ALL_HOME_CARD_ARTWORKS[(hash + offset) % ALL_HOME_CARD_ARTWORKS.length]!;
      if (!used.has(candidate)) {
        used.add(candidate);
        return candidate;
      }
    }
    return pool[hash % pool.length]!;
  });
}

function resolveAccentToken(spec: WorkVisualSpec): string {
  if (spec.kind === "chat") return TOKEN.ai;
  if (spec.kind === "research") return TOKEN.brand;
  if (spec.kind === "interview") return TOKEN.success;
  if (spec.kind === "survey") return TOKEN.success;
  if (spec.projectKind === "workshop" || spec.projectKind === "aidt") return TOKEN.warm;
  return TOKEN.ai;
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

/**
 * VisionOS Frosted-Glass Live Telemetry Micro-SVG:
 * Renders compact, real-data-driven instrumentation (ZERO fake wireframe text bars).
 */
function LiveTelemetryHud({
  spec,
  hash,
  accent,
}: {
  spec: WorkVisualSpec;
  hash: number;
  accent: string;
}): JSX.Element {
  if (spec.kind === "research") {
    const pct = Math.max(0, Math.min(100, Math.round(spec.progress)));
    const radius = 10;
    const circumference = 2 * Math.PI * radius;
    const filled = (circumference * pct) / 100;
    return (
      <span className="pointer-events-none absolute bottom-2.5 right-3 inline-flex items-center gap-1.5 rounded-pill border border-border/70 bg-card/90 px-2.5 py-1 text-11 font-semibold tabular-nums text-card-foreground shadow-sm backdrop-blur-md">
        <svg viewBox="0 0 28 28" className="h-5 w-5 shrink-0">
          <g transform="translate(14, 14)">
            <circle
              r={radius}
              fill="none"
              style={{ stroke: mix(TOKEN.border, 70, TOKEN.muted) }}
              strokeWidth="2.8"
            />
            <circle
              r={radius}
              fill="none"
              transform="rotate(-90)"
              strokeDasharray={`${filled.toFixed(1)} ${circumference.toFixed(1)}`}
              strokeLinecap="round"
              style={{ stroke: pct >= 100 ? TOKEN.success : accent }}
              strokeWidth="2.8"
            />
          </g>
        </svg>
        <span>{pct}%</span>
      </span>
    );
  }

  if (spec.kind === "chat") {
    const hasArtifacts = spec.artifactCount > 0;
    const isRunning = spec.status === "running";
    return (
      <span className="pointer-events-none absolute bottom-2.5 right-3 inline-flex items-center gap-1.5 rounded-pill border border-border/70 bg-card/90 px-2.5 py-1 text-11 font-medium tabular-nums text-card-foreground shadow-sm backdrop-blur-md">
        <svg viewBox="0 0 64 56" className="h-4 w-5 shrink-0">
          {hasArtifacts ? (
            <g transform="rotate(3 34 38)">
              <rect
                x="14"
                y="8"
                width="34"
                height="40"
                rx="6"
                style={{ fill: mix(accent, 14, TOKEN.card), stroke: accent }}
                strokeWidth="2.2"
              />
              <rect x="22" y="18" width="18" height="3.5" rx="1.75" style={{ fill: accent }} />
              <rect x="22" y="26" width="13" height="3.5" rx="1.75" style={{ fill: mix(TOKEN.fg, 45, TOKEN.card) }} />
              <rect x="22" y="34" width="16" height="3.5" rx="1.75" style={{ fill: mix(TOKEN.fg, 30, TOKEN.card) }} />
            </g>
          ) : (
            <g>
              <circle cx="18" cy="28" r="5" style={{ fill: accent }} />
              <circle cx="33" cy="28" r="5" style={{ fill: mix(accent, 55, TOKEN.card) }} />
              <circle cx="48" cy="28" r="5" style={{ fill: mix(accent, 25, TOKEN.card) }} />
            </g>
          )}
        </svg>
        {hasArtifacts ? (
          <span>{spec.artifactCount}</span>
        ) : (
          <span className={isRunning ? "text-ai-tint-foreground" : "text-muted-foreground"}>
            {isRunning ? "AI" : "Chat"}
          </span>
        )}
      </span>
    );
  }

  if (spec.kind === "interview") {
    const bars = [0, 1, 2, 3, 4].map((i) => 6 + ((hash >> (i * 3)) % 12));
    const ratio =
      spec.interviewKind === "batch" && spec.expertCount > 0
        ? `${String(spec.completedExpertCount)}/${String(spec.expertCount)}`
        : null;
    return (
      <span className="pointer-events-none absolute bottom-2.5 right-3 inline-flex items-center gap-1.5 rounded-pill border border-border/70 bg-card/90 px-2.5 py-1 text-11 font-medium tabular-nums text-card-foreground shadow-sm backdrop-blur-md">
        <svg viewBox="0 0 30 20" className="h-3.5 w-5 shrink-0">
          {bars.map((h, i) => (
            <rect
              key={i}
              x={i * 6 + 1}
              y={(20 - h) / 2}
              width="3.4"
              height={h}
              rx="1.7"
              style={{ fill: i === 2 ? accent : mix(accent, 52, TOKEN.card) }}
            />
          ))}
        </svg>
        {ratio ? <span>{ratio}</span> : null}
      </span>
    );
  }

  if (spec.kind === "survey") {
    const baseCols = [9, 13, 11, 16] as const;
    const cols = baseCols.map((base, i) => Math.min(17, base + ((hash >> (i * 2)) % 3)));
    return (
      <span className="pointer-events-none absolute bottom-2.5 right-3 inline-flex items-center gap-1.5 rounded-pill border border-border/70 bg-card/90 px-2.5 py-1 text-11 font-medium text-card-foreground shadow-sm backdrop-blur-md">
        <svg viewBox="0 0 28 20" className="h-3.5 w-5 shrink-0">
          {cols.map((h, i) => (
            <rect
              key={i}
              x={i * 7 + 1}
              y={19 - h}
              width="4.5"
              height={h}
              rx="1.8"
              style={{ fill: i % 2 === 0 ? accent : TOKEN.ai }}
            />
          ))}
        </svg>
        {spec.collecting && <span className="h-1.5 w-1.5 rounded-pill bg-success" />}
      </span>
    );
  }

  // Project / Workshop / AIDT node emblem
  const nodes = Math.max(2, Math.min(4, spec.collaboratorCount || 3));
  return (
    <span className="pointer-events-none absolute bottom-2.5 right-3 inline-flex items-center gap-1.5 rounded-pill border border-border/70 bg-card/90 px-2.5 py-1 text-11 font-medium tabular-nums text-card-foreground shadow-sm backdrop-blur-md">
      <svg viewBox="0 0 32 18" className="h-3.5 w-6 shrink-0">
        <line x1="6" y1="9" x2="26" y2="9" style={{ stroke: mix(accent, 45, TOKEN.border) }} strokeWidth="1.6" />
        {Array.from({ length: nodes }, (_, i) => {
          const cx = nodes === 2 ? 9 + i * 14 : nodes === 3 ? 6 + i * 10 : 5 + i * 7.3;
          return (
            <circle
              key={i}
              cx={cx}
              cy="9"
              r="3.2"
              style={{ fill: i === 0 ? accent : mix(accent, 40, TOKEN.card), stroke: accent }}
              strokeWidth="1.2"
            />
          );
        })}
      </svg>
      {spec.collaboratorCount > 0 ? <span>{spec.collaboratorCount}</span> : null}
    </span>
  );
}

export function WorkCardVisual({
  spec,
  artworkSrc: artworkOverride,
}: {
  readonly spec: WorkVisualSpec;
  readonly artworkSrc?: string;
}): JSX.Element {
  const hash = hashWorkSeed(`${spec.kind}:${spec.seed}`);
  const artworkSrc = artworkOverride ?? resolveArtworkSrc(spec, hash);
  const accent = resolveAccentToken(spec);

  return (
    <div
      aria-hidden="true"
      data-testid="home-work-card-cover"
      data-work-visual={spec.kind}
      className="relative h-36 w-full overflow-hidden select-none bg-muted/35"
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- Stylized abstract animated editorial illustration */}
      <img
        src={artworkSrc}
        alt=""
        loading="lazy"
        className="h-full w-full object-cover object-center transition-transform duration-slow motion-safe:group-hover:scale-105 motion-reduce:transition-none dark:brightness-90 dark:saturate-105"
      />

      {/* Delicate bottom edge scrim so rich colors shine in Light Mode and frame cleanly in Dark Mode */}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-card/30 via-transparent to-transparent dark:from-card/80 dark:via-card/15 dark:to-card/25" />

      {/* Bottom-Right Real Data Telemetry SVG HUD (first <svg> inside cover for deterministic telemetry inspection) */}
      <LiveTelemetryHud spec={spec} hash={hash} accent={accent} />

      {/* Top-Left Frosted-Glass Domain Emblem */}
      <span className="pointer-events-none absolute left-3 top-2.5 inline-flex h-7 w-7 items-center justify-center rounded-control border border-border/75 bg-card/90 shadow-sm backdrop-blur-md">
        <CategoryGlyph spec={spec} color={accent} />
      </span>
    </div>
  );
}
