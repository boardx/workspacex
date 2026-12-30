"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

/**
 * WorkspaceX 抽象 X 化蝶液态丝绸三维动效（issue #8895，10 轮 Apple 工业与动效设计迭代）。
 *
 * 设计核心：
 *   1. 双重意象合一（Abstract X ⇄ Gossamer Butterfly）：
 *      四片宽幅半透明丝绸翼帆严格沿共线交叉对角轴（`\` 左上前翅 ⟷ 右下后翅，`/` 右上前翅 ⟷ 左下后翅）
 *      舒展，中心交汇处如双色玻璃丝带叠合折射出深红宝石光核（呼应品牌提案「人的暖橙意图与 AI 的玫粉探索
 *      交汇于同一点」）；同时保持 1.28:1 前后翅展比例与流线腰线切口，一眼即是 X，动起来即是蝴蝶。
 *   2. 真正三维透视与生物相位波（True 3D Dihedral & Phase-Lagged Wave）：
 *      采用 GPU 合成的 CSS 3D 透视舞台（`perspective` + `preserve-3d`）与 3/4 空间微侧倾机位，
 *      前翅领拍、后翅带 10% 周期空气动力学相位差柔顺跟随，配合「双拍升力 + 悬停舒展滑翔」物理节奏，
 *      全周期世界视角控制在无锯齿区间内，彻底告别平面 2D 挤压或剪刀式重叠。
 *   3. 极致克制（Chanel Subtraction）：
 *      剥离仪表盘虚线圆环、追逐旋转圆弧、散落噪点与粗灰底进度槽；仅以底部随升力呼吸的柔和椭球焦散投影
 *      锚定空间感，并在 `resting`（静栖微呼吸）与 `prefers-reduced-motion: reduce`（静态三维展翅）下优雅降级。
 */

export const WORKSPACEX_X_FOREWING_LEFT_PATH =
  "M 96 83 C 86 67, 61 36, 35 28 C 17 23, 10 39, 21 60 C 32 80, 61 94, 86 98.5 C 91 99.4, 94.5 99.5, 96 98 Z";

export const WORKSPACEX_X_FOREWING_RIGHT_PATH =
  "M 96 82 C 107 64, 133 31, 159 23 C 177 18, 184 35, 172 57 C 160 79, 131 94, 106 98.5 C 101 99.4, 97.5 99.5, 96 98 Z";

export const WORKSPACEX_X_HINDWING_LEFT_PATH =
  "M 96 94 C 82 96, 51 106, 34 125 C 21 139, 31 157, 51 152 C 71 147, 87 127, 94.2 109 C 95.5 105, 96 100, 96 94 Z";

export const WORKSPACEX_X_HINDWING_RIGHT_PATH =
  "M 96 94 C 110 96, 141 107, 158 127 C 170 142, 159 160, 139 154 C 119 148, 103 128, 97.6 109 C 96.4 105, 96 100, 96 94 Z";

export const WORKSPACEX_X_NEXUS_CORE_PATH =
  "M 96 82 C 98.8 87, 101.5 92, 101.5 96 C 101.5 100, 98.8 105, 96 110 C 93.2 105, 90.5 100, 90.5 96 C 90.5 92, 93.2 87, 96 82 Z";

const FORE_LEFT_SHEEN_PATH =
  "M 93 86 C 83 72, 61 45, 39 38 C 25 34, 21 46, 30 61 C 39 76, 64 89, 89 95.5 Z";
const FORE_RIGHT_SHEEN_PATH =
  "M 99 85 C 110 70, 132 41, 155 34 C 169 30, 173 43, 163 59 C 153 75, 128 89, 103 95.5 Z";

const FORE_LEFT_SPECULAR_PATH =
  "M 92 83 C 82 67, 59 37, 35 29.5 C 20 25, 14 37, 21 54";
const FORE_RIGHT_SPECULAR_PATH =
  "M 100 82 C 111 64, 135 32, 159 24.5 C 174 20, 180 33, 173 51";

export type WorkspaceXButterflyLoaderVariant = "loading" | "resting";
export type WorkspaceXButterflyLoaderSize = "sm" | "md" | "lg" | "xl";

const SIZE_CONFIG: Record<
  WorkspaceXButterflyLoaderSize,
  { box: string; perspective: string; showCaustic: boolean }
> = {
  sm: { box: "h-8 w-8", perspective: "110px", showCaustic: false },
  md: { box: "h-14 w-14", perspective: "180px", showCaustic: false },
  lg: { box: "h-24 w-24", perspective: "296px", showCaustic: true },
  xl: { box: "h-28 w-28", perspective: "348px", showCaustic: true },
};

const RIG_BASE_POSE: React.CSSProperties = {
  transformStyle: "preserve-3d",
  transform: "translateY(0px) rotateX(17deg) rotateY(-11deg) rotateZ(-6deg)",
};

const PLANE_ORIGIN: React.CSSProperties = {
  transformOrigin: "50% 50%",
};

const CAUSTIC_ORIGIN: React.CSSProperties = {
  transformBox: "fill-box",
  transformOrigin: "50% 50%",
};

const COLOR_WARM = "hsl(var(--brand-warm))";
const COLOR_CORAL = "color-mix(in srgb, hsl(var(--brand-warm)) 52%, hsl(var(--brand)))";
const COLOR_BRAND = "hsl(var(--brand))";
const COLOR_RUBY = "color-mix(in srgb, hsl(var(--brand)) 72%, black)";
const COLOR_CHAMPAIGNE = "color-mix(in srgb, hsl(var(--brand-warm)) 34%, white)";
const COLOR_FROST = "color-mix(in srgb, hsl(var(--brand-warm)) 14%, white)";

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
  const isResting = variant === "resting";
  const cfg = SIZE_CONFIG[size];

  const causticGradId = `wsx-xbf-caustic-${uid}`;
  const lrGradId = `wsx-xbf-lr-${uid}`;
  const llGradId = `wsx-xbf-ll-${uid}`;
  const urGradId = `wsx-xbf-ur-${uid}`;
  const urSheenId = `wsx-xbf-urs-${uid}`;
  const urRimId = `wsx-xbf-urr-${uid}`;
  const ulGradId = `wsx-xbf-ul-${uid}`;
  const ulSheenId = `wsx-xbf-uls-${uid}`;
  const ulRimId = `wsx-xbf-ulr-${uid}`;
  const nexusGradId = `wsx-xbf-nx-${uid}`;

  return (
    <div
      aria-hidden="true"
      data-testid={testId}
      data-variant={variant}
      className={cn("inline-flex flex-col items-center justify-center gap-2.5 select-none", className)}
    >
      <div
        style={{ perspective: cfg.perspective }}
        className={cn("relative flex shrink-0 items-center justify-center", cfg.box)}
      >
        {/* 底部柔和椭球焦散反射：随升力呼吸凝聚与舒展，无边框无圆环束缚 */}
        {cfg.showCaustic && (
          <svg
            viewBox="0 0 192 192"
            className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
          >
            <defs>
              <radialGradient id={causticGradId} cx="50%" cy="50%" r="50%">
                <stop offset="0%" style={{ stopColor: COLOR_BRAND, stopOpacity: 0.18 }} />
                <stop offset="55%" style={{ stopColor: COLOR_WARM, stopOpacity: 0.08 }} />
                <stop offset="100%" style={{ stopColor: COLOR_WARM, stopOpacity: 0 }} />
              </radialGradient>
            </defs>
            <ellipse
              cx="96"
              cy="170"
              rx="45"
              ry="9.5"
              fill={`url(#${causticGradId})`}
              style={CAUSTIC_ORIGIN}
              className={cn(
                "motion-reduce:animate-none",
                isResting ? "animate-wsx-butterfly-caustic-rest" : "animate-wsx-butterfly-caustic",
              )}
            />
          </svg>
        )}

        {/* 三维微侧倾悬浮舞台：前翅领拍、后翅 10% 相位差柔顺跟随 */}
        <div
          style={RIG_BASE_POSE}
          className={cn(
            "relative h-full w-full motion-reduce:animate-none",
            isResting ? "animate-wsx-butterfly-rig-rest" : "animate-wsx-butterfly-glide",
          )}
        >
          {/* 1. 右下后翅（\ 对角线尾翼） */}
          <svg
            viewBox="0 0 192 192"
            style={PLANE_ORIGIN}
            className={cn(
              "absolute inset-0 h-full w-full overflow-visible motion-reduce:animate-none",
              isResting ? "animate-wsx-wing-rest-right" : "animate-wsx-wing-hind-right",
            )}
          >
            <defs>
              <linearGradient id={lrGradId} x1="6%" y1="6%" x2="92%" y2="92%">
                <stop offset="0%" style={{ stopColor: COLOR_RUBY }} />
                <stop offset="46%" style={{ stopColor: COLOR_BRAND }} />
                <stop offset="100%" style={{ stopColor: COLOR_CORAL }} />
              </linearGradient>
            </defs>
            <path d={WORKSPACEX_X_HINDWING_RIGHT_PATH} fill={`url(#${lrGradId})`} fillOpacity={0.84} />
          </svg>

          {/* 2. 左下后翅（/ 对角线尾翼） */}
          <svg
            viewBox="0 0 192 192"
            style={PLANE_ORIGIN}
            className={cn(
              "absolute inset-0 h-full w-full overflow-visible motion-reduce:animate-none",
              isResting ? "animate-wsx-wing-rest-left" : "animate-wsx-wing-hind-left",
            )}
          >
            <defs>
              <linearGradient id={llGradId} x1="94%" y1="6%" x2="10%" y2="92%">
                <stop offset="0%" style={{ stopColor: COLOR_RUBY }} />
                <stop offset="46%" style={{ stopColor: COLOR_BRAND }} />
                <stop offset="100%" style={{ stopColor: COLOR_WARM }} />
              </linearGradient>
            </defs>
            <path d={WORKSPACEX_X_HINDWING_LEFT_PATH} fill={`url(#${llGradId})`} fillOpacity={0.86} />
          </svg>

          {/* 3. 右上前翅（/ 对角线昂扬主翼 + 内部薄纱折射层 + 渐变收尖前缘高光） */}
          <svg
            viewBox="0 0 192 192"
            style={PLANE_ORIGIN}
            className={cn(
              "absolute inset-0 h-full w-full overflow-visible motion-reduce:animate-none",
              isResting ? "animate-wsx-wing-rest-right" : "animate-wsx-wing-fore-right",
            )}
          >
            <defs>
              <linearGradient id={urGradId} x1="6%" y1="90%" x2="94%" y2="10%">
                <stop offset="0%" style={{ stopColor: COLOR_RUBY }} />
                <stop offset="38%" style={{ stopColor: COLOR_BRAND }} />
                <stop offset="78%" style={{ stopColor: COLOR_CORAL }} />
                <stop offset="100%" style={{ stopColor: COLOR_WARM }} />
              </linearGradient>
              <linearGradient id={urSheenId} x1="15%" y1="85%" x2="88%" y2="18%">
                <stop offset="0%" style={{ stopColor: COLOR_BRAND, stopOpacity: 0 }} />
                <stop offset="55%" style={{ stopColor: COLOR_CHAMPAIGNE, stopOpacity: 0.26 }} />
                <stop offset="100%" style={{ stopColor: COLOR_FROST, stopOpacity: 0.38 }} />
              </linearGradient>
              <linearGradient id={urRimId} x1="0%" y1="100%" x2="100%" y2="0%">
                <stop offset="0%" style={{ stopColor: COLOR_FROST, stopOpacity: 0 }} />
                <stop offset="55%" style={{ stopColor: COLOR_FROST, stopOpacity: 0.6 }} />
                <stop offset="100%" style={{ stopColor: COLOR_FROST, stopOpacity: 0.1 }} />
              </linearGradient>
            </defs>
            <path d={WORKSPACEX_X_FOREWING_RIGHT_PATH} fill={`url(#${urGradId})`} fillOpacity={0.91} />
            <path d={FORE_RIGHT_SHEEN_PATH} fill={`url(#${urSheenId})`} />
            <path
              d={FORE_RIGHT_SPECULAR_PATH}
              fill="none"
              stroke={`url(#${urRimId})`}
              strokeWidth="1.3"
              strokeLinecap="round"
            />
          </svg>

          {/* 4. 左上前翅（\ 对角线暖橙主翼 + 内部薄纱折射层 + 渐变收尖前缘高光） */}
          <svg
            viewBox="0 0 192 192"
            style={PLANE_ORIGIN}
            className={cn(
              "absolute inset-0 h-full w-full overflow-visible motion-reduce:animate-none",
              isResting ? "animate-wsx-wing-rest-left" : "animate-wsx-wing-fore-left",
            )}
          >
            <defs>
              <linearGradient id={ulGradId} x1="10%" y1="14%" x2="94%" y2="90%">
                <stop offset="0%" style={{ stopColor: COLOR_WARM }} />
                <stop offset="38%" style={{ stopColor: COLOR_CORAL }} />
                <stop offset="80%" style={{ stopColor: COLOR_BRAND }} />
                <stop offset="100%" style={{ stopColor: COLOR_RUBY }} />
              </linearGradient>
              <linearGradient id={ulSheenId} x1="88%" y1="86%" x2="16%" y2="20%">
                <stop offset="0%" style={{ stopColor: COLOR_BRAND, stopOpacity: 0 }} />
                <stop offset="50%" style={{ stopColor: COLOR_CHAMPAIGNE, stopOpacity: 0.28 }} />
                <stop offset="100%" style={{ stopColor: COLOR_FROST, stopOpacity: 0.42 }} />
              </linearGradient>
              <linearGradient id={ulRimId} x1="100%" y1="100%" x2="0%" y2="0%">
                <stop offset="0%" style={{ stopColor: COLOR_FROST, stopOpacity: 0 }} />
                <stop offset="55%" style={{ stopColor: COLOR_FROST, stopOpacity: 0.65 }} />
                <stop offset="100%" style={{ stopColor: COLOR_FROST, stopOpacity: 0.12 }} />
              </linearGradient>
            </defs>
            <path d={WORKSPACEX_X_FOREWING_LEFT_PATH} fill={`url(#${ulGradId})`} fillOpacity={0.93} />
            <path d={FORE_LEFT_SHEEN_PATH} fill={`url(#${ulSheenId})`} />
            <path
              d={FORE_LEFT_SPECULAR_PATH}
              fill="none"
              stroke={`url(#${ulRimId})`}
              strokeWidth="1.3"
              strokeLinecap="round"
            />
          </svg>

          {/* 5. X 丝带交汇折光核心（无生硬白线钉脚，模拟双层彩色玻璃叠合色深） */}
          <svg
            viewBox="0 0 192 192"
            style={{ transform: "translateZ(1.5px)" }}
            className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
          >
            <defs>
              <radialGradient id={nexusGradId} cx="50%" cy="50%" r="50%">
                <stop offset="0%" style={{ stopColor: COLOR_RUBY, stopOpacity: 0.48 }} />
                <stop offset="100%" style={{ stopColor: COLOR_RUBY, stopOpacity: 0 }} />
              </radialGradient>
            </defs>
            <path d={WORKSPACEX_X_NEXUS_CORE_PATH} fill={`url(#${nexusGradId})`} />
          </svg>
        </div>
      </div>

      {showProgressTrack && !isResting && (
        <span className="relative block h-0.5 w-10 overflow-hidden rounded-pill bg-border-subtle/50">
          <span
            style={{
              backgroundImage: `linear-gradient(90deg, transparent, ${COLOR_WARM}, ${COLOR_BRAND}, transparent)`,
            }}
            className="block h-full w-5 rounded-pill animate-wsx-shimmer-bar motion-reduce:hidden"
          />
        </span>
      )}
    </div>
  );
}
