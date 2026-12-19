"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

/**
 * WorkspaceX 官方 X Logo「化蝶振翅」品牌加载动效（issue #8465）。
 *
 * 设计溯源：
 *   1. 图形严格取自官方四瓣有机水滴 X 图形标（`public/apple-icon.png` 亚像素轮廓拟合成
 *      C1 连续三次贝塞尔曲线），在完全展翅（或 `prefers-reduced-motion: reduce` 静态）时，
 *      轮廓与官方 X 徽标一致。
 *   2. 官方 X 图形标的四瓣水滴本身即是一只侧身展翅飞行的蝴蝶：上下腰点连线天然构成
 *      -9.85° 的蝶身中轴。组件在标准正坐标 `viewBox="0 0 192 192"` 中将蝶身中轴中心置于
 *      `(96, 96)`，通过 `transformBox: "view-box"` + `transformOrigin: "96px 96px"` 让左右双翼
 *      严格锚定在 `x = 96` 蝶身中轴做 3D 透视非对称扇翅，配合轻盈升力滑翔、呼吸柔光、
 *      破茧航迹细环与蝶翼微光星尘，直观呈现「WorkspaceX 的 X 就是一只正在展翅的蝴蝶」。
 *   3. 语义双态：
 *      · `loading`（默认）：灵动双拍翅 + 悬浮滑翔 + 破茧流光环 + 蝶翼星尘（用于会话检查、
 *        组织切换、登录态门禁等正在加载场景）。
 *      · `resting`：蝴蝶静栖微呼吸（用于 `session-dependency-failed` 等「服务暂不可用、
 *        登录态已保留」场景，替代原先灰暗空方块，传达「安稳停驻、随时可重试复飞」）。
 */

export const WORKSPACEX_X_RIGHT_WINGS_PATH =
  "M96 78.4C100.8 78.4 106.7 75.2 110.4 71.6C114.1 68 115.5 61.7 118.1 56.8C120.7 51.9 122.3 45.9 126 42.2C129.7 38.4 135.3 35 140.3 34.2C145.4 33.4 152.4 34.4 156.4 37.2C160.4 40.1 163.9 46.3 164.2 51.2C164.5 56 161.5 62.3 158.2 66.4C154.9 70.4 149.4 73.4 144.4 75.5C139.3 77.5 133.3 77.1 128 78.7C122.7 80.2 115.8 81.3 112.6 84.7C109.3 88.1 106.8 95.4 108.3 99.3C109.9 103.3 117 106.1 121.9 108.4C126.8 110.7 133.4 110.2 137.8 113.1C142.1 116.1 146 121.2 147.8 126.1C149.6 131.1 149.4 137.4 148.6 142.7C147.7 148 146 154.3 142.6 158C139.2 161.7 132.7 165 128 164.7C123.3 164.3 117.3 160.3 114.5 156.1C111.7 152 112.1 145.3 111 139.9C109.9 134.4 110.6 127.8 108.1 123.4C105.6 119.1 100 113.6 96 113.6C91.5 113.6 91.5 78.4 96 78.4Z";

export const WORKSPACEX_X_LEFT_WINGS_PATH =
  "M96 113.6C92.1 113.6 88 117.7 84.4 120.5C80.9 123.3 78.5 127.9 74.8 130.6C71.1 133.2 66.5 136 62.2 136.2C58 136.4 51.6 134.7 49.5 131.8C47.4 128.8 47.7 122.2 49.4 118.5C51.2 114.8 55.9 111.7 59.9 109.8C64 107.9 69.2 108.4 73.6 107C77.9 105.6 84.1 104.3 85.9 101.3C87.7 98.4 86.8 92.1 84.3 89.3C81.9 86.5 75.7 86 71.4 84.5C67 82.9 61.9 82.5 58.3 80C54.7 77.5 50.7 73.5 49.7 69.5C48.7 65.5 50 58.9 52.6 56C55.1 53.1 61.1 51.9 65.2 52.3C69.3 52.7 73.9 55.6 77.2 58.5C80.6 61.4 82.3 66.4 85.4 69.7C88.5 73 92.5 78.4 96 78.4C100.5 78.4 100.5 113.6 96 113.6Z";

export const WORKSPACEX_X_THORAX_PATH =
  "M96 78.4C99.4 78.4 100.2 87 100.2 96C100.2 105 99.4 113.6 96 113.6C92.6 113.6 91.8 105 91.8 96C91.8 87 92.6 78.4 96 78.4Z";

/** 在标准正坐标 `viewBox="0 0 192 192"` 下，`96px 96px` 恒等于蝶身铰链中心 `(96, 96)`。 */
const SPINE_ORIGIN: React.CSSProperties = {
  transformBox: "view-box",
  transformOrigin: "96px 96px",
};

const WING_SPORES: ReadonlyArray<{
  cx: number;
  cy: number;
  r: number;
  sx: string;
  sy: string;
  delay: string;
  warm?: boolean;
}> = [
  { cx: 148, cy: 46, r: 2.3, sx: "10px", sy: "-12px", delay: "0s" },
  { cx: 50, cy: 60, r: 2, sx: "-10px", sy: "-10px", delay: "0.6s", warm: true },
  { cx: 140, cy: 148, r: 2, sx: "9px", sy: "9px", delay: "1.2s" },
  { cx: 50, cy: 130, r: 1.8, sx: "-9px", sy: "8px", delay: "1.8s", warm: true },
];

export type WorkspaceXButterflyLoaderVariant = "loading" | "resting";
export type WorkspaceXButterflyLoaderSize = "sm" | "md" | "lg" | "xl";

const SIZE_CLASS: Record<WorkspaceXButterflyLoaderSize, string> = {
  sm: "h-8 w-8",
  md: "h-14 w-14",
  lg: "h-24 w-24",
  xl: "h-28 w-28",
};

export interface WorkspaceXButterflyLoaderProps {
  readonly variant?: WorkspaceXButterflyLoaderVariant;
  readonly size?: WorkspaceXButterflyLoaderSize;
  readonly showProgressTrack?: boolean;
  readonly className?: string;
  readonly testId?: string;
}

export function WorkspaceXButterflyLoader({
  variant = "loading",
  size = "lg",
  showProgressTrack = false,
  className,
  testId = "workspacex-butterfly-loader",
}: WorkspaceXButterflyLoaderProps): JSX.Element {
  const uid = React.useId().replace(/:/g, "");
  const wingGradId = `wsx-bf-wing-${uid}`;
  const sheenGradId = `wsx-bf-sheen-${uid}`;
  const auraGradId = `wsx-bf-aura-${uid}`;
  const orbitGradId = `wsx-bf-orbit-${uid}`;
  const isResting = variant === "resting";

  return (
    <div
      aria-hidden="true"
      data-testid={testId}
      data-variant={variant}
      className={cn("inline-flex flex-col items-center justify-center gap-3 select-none", className)}
    >
      <svg
        viewBox="0 0 192 192"
        className={cn("shrink-0 overflow-visible", SIZE_CLASS[size])}
      >
        <defs>
          {/* 连续贯穿四瓣蝶翼与蝶身的官方品牌暖橙 → 洋红品红渐变（展翅时零接缝） */}
          <linearGradient
            id={wingGradId}
            gradientUnits="userSpaceOnUse"
            x1="48"
            y1="54"
            x2="148"
            y2="154"
          >
            <stop offset="0%" style={{ stopColor: "hsl(var(--brand-warm))" }} />
            <stop offset="100%" style={{ stopColor: "hsl(var(--brand))" }} />
          </linearGradient>

          {/* 蝶翼表层丝绸柔光高光层，还原官方图形标的温润立体感而无生硬描边 */}
          <radialGradient
            id={sheenGradId}
            gradientUnits="userSpaceOnUse"
            cx="76"
            cy="64"
            r="92"
          >
            <stop offset="0%" style={{ stopColor: "hsl(var(--brand-foreground))", stopOpacity: 0.24 }} />
            <stop offset="55%" style={{ stopColor: "hsl(var(--brand-foreground))", stopOpacity: 0.06 }} />
            <stop offset="100%" style={{ stopColor: "hsl(var(--brand-foreground))", stopOpacity: 0 }} />
          </radialGradient>

          {/* 呼吸背景柔光 */}
          <radialGradient id={auraGradId} cx="50%" cy="50%" r="50%">
            <stop offset="0%" style={{ stopColor: "hsl(var(--brand-warm))", stopOpacity: 0.3 }} />
            <stop offset="52%" style={{ stopColor: "hsl(var(--brand))", stopOpacity: 0.16 }} />
            <stop offset="100%" style={{ stopColor: "hsl(var(--brand))", stopOpacity: 0 }} />
          </radialGradient>

          {/* 破茧流光航迹环渐变 */}
          <linearGradient id={orbitGradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" style={{ stopColor: "hsl(var(--brand-warm))", stopOpacity: 0.9 }} />
            <stop offset="65%" style={{ stopColor: "hsl(var(--brand))", stopOpacity: 0.75 }} />
            <stop offset="100%" style={{ stopColor: "hsl(var(--brand))", stopOpacity: 0 }} />
          </linearGradient>
        </defs>

        {/* 1. 品牌双色呼吸光晕 */}
        <circle
          cx="96"
          cy="96"
          r="86"
          fill={`url(#${auraGradId})`}
          style={SPINE_ORIGIN}
          className={cn(
            "motion-reduce:animate-none",
            isResting ? "animate-wsx-butterfly-aura-rest" : "animate-wsx-butterfly-aura",
          )}
        />

        {/* 2. 破茧航迹外环（极细同心虚线环 + 流光弧段） */}
        <circle
          cx="96"
          cy="96"
          r="80"
          fill="none"
          strokeWidth="1"
          strokeDasharray="2 7"
          strokeLinecap="round"
          className="stroke-border opacity-70"
        />
        {!isResting && (
          <circle
            cx="96"
            cy="96"
            r="80"
            fill="none"
            stroke={`url(#${orbitGradId})`}
            strokeWidth="1.75"
            strokeDasharray="92 410"
            strokeLinecap="round"
            style={SPINE_ORIGIN}
            className="animate-wsx-butterfly-orbit motion-reduce:animate-none"
          />
        )}

        {/* 3. 蝶翼微光星尘（仅活跃飞行加载态浮现） */}
        {!isResting &&
          WING_SPORES.map((spore, idx) => (
            <circle
              key={idx}
              cx={spore.cx}
              cy={spore.cy}
              r={spore.r}
              style={
                {
                  ...SPINE_ORIGIN,
                  "--sx": spore.sx,
                  "--sy": spore.sy,
                  animationDelay: spore.delay,
                  fill: spore.warm ? "hsl(var(--brand-warm))" : "hsl(var(--brand))",
                } as React.CSSProperties
              }
              className="opacity-0 animate-wsx-butterfly-spore motion-reduce:hidden"
            />
          ))}

        {/* 4. 官方 X 化蝶主体：整体悬浮升力 + 沿 (96, 96) -9.85° 天然蝶身胸轴铰接的双翼 */}
        <g
          style={SPINE_ORIGIN}
          className={cn(
            "motion-reduce:animate-none",
            !isResting && "animate-wsx-butterfly-glide",
          )}
        >
          {/* 视觉重心微调 (-6, -2) 并还原官方 -9.85° 蝶身倾角；内部铰链严格固定在 (96, 96) */}
          <g transform="translate(-6 -2) rotate(-9.85 96 96)">
            {/* 左翼对（暖橙主调前翅 + 珊瑚后翅，绕 x=96 蝶身轴扇动） */}
            <g
              style={SPINE_ORIGIN}
              className={cn(
                "motion-reduce:animate-none",
                isResting ? "animate-wsx-wing-rest" : "animate-wsx-wing-left",
              )}
            >
              <path d={WORKSPACEX_X_LEFT_WINGS_PATH} fill={`url(#${wingGradId})`} />
              <path d={WORKSPACEX_X_LEFT_WINGS_PATH} fill={`url(#${sheenGradId})`} />
            </g>

            {/* 右翼对（大展幅珊瑚粉前翅 + 亮品红后翅，绕 x=96 蝶身轴做 3D 视差扇动） */}
            <g
              style={SPINE_ORIGIN}
              className={cn(
                "motion-reduce:animate-none",
                isResting ? "animate-wsx-wing-rest" : "animate-wsx-wing-right",
              )}
            >
              <path d={WORKSPACEX_X_RIGHT_WINGS_PATH} fill={`url(#${wingGradId})`} />
              <path d={WORKSPACEX_X_RIGHT_WINGS_PATH} fill={`url(#${sheenGradId})`} />
            </g>

            {/* 蝶身中轴（共用同一坐标系渐变与柔光层，展翅时零接缝，收翅时随双翼透光自然凸显蝶身） */}
            <path d={WORKSPACEX_X_THORAX_PATH} fill={`url(#${wingGradId})`} />
            <path d={WORKSPACEX_X_THORAX_PATH} fill={`url(#${sheenGradId})`} />
          </g>
        </g>
      </svg>

      {showProgressTrack && (
        <span className="relative block h-1 w-24 overflow-hidden rounded-pill bg-muted">
          <span
            style={{
              backgroundImage:
                "linear-gradient(90deg, transparent, hsl(var(--brand-warm)), hsl(var(--brand)), transparent)",
            }}
            className="block h-full w-12 rounded-pill animate-wsx-shimmer-bar motion-reduce:hidden"
          />
        </span>
      )}
    </div>
  );
}
