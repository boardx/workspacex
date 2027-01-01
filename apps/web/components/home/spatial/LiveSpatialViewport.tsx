"use client";

import Image from "next/image";
import Link from "next/link";
import * as React from "react";
import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  ChevronDown,
  ChevronLeft,
  Maximize,
  Minimize,
  RotateCcw,
  Sparkles,
  UserRound,
  UsersRound,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { ActivityGroup } from "./activity-model";
import type { Layout, Mode } from "./mission";
import type { renderCampus } from "./render";
import { roomSignal } from "./room-signals";
import { roomIcons } from "./shared";
import { liveBlueprints } from "./Spaces";

export interface SpatialAreaItem {
  readonly name: string;
  readonly href: string;
  readonly count: number | null;
  readonly purpose: string;
  readonly action: string;
  readonly assist: string;
  readonly prompt: string;
}

interface LiveSpatialViewportProps {
  readonly zone: number;
  readonly select: (zone: number) => void;
  readonly mode: Mode;
  readonly config: Layout;
  readonly areas: readonly SpatialAreaItem[];
  readonly groups: ActivityGroup[] | null;
  readonly onDraft: (prompt: string) => void;
  readonly zh: boolean;
  readonly onSettings: () => void;
  readonly onMode: (mode: Mode) => void;
  readonly onClose: () => void;
}

/**
 * Pure 3D WebGL Spatial Campus Viewport (100% Tailwind + shadcn, native Light & Dark Mode).
 *
 * - Mounted ONLY when the user explicitly toggles `[3D 空间]` on `/home`.
 * - Zero `view-list` mode, zero `wx-roomlist` fallback list, zero duplicate `room-list`/`room-resume`
 *   DOM blocks, zero legacy `.wx-home` CSS dependencies.
 * - Gracefully degrades to a framed static scene card + Retry button when WebGL is unavailable.
 */
export function LiveSpatialViewport({
  zone,
  select,
  mode,
  config,
  areas,
  groups,
  onDraft,
  zh,
  onSettings,
  onMode,
  onClose,
}: LiveSpatialViewportProps): JSX.Element {
  const containerRef = useRef<HTMLElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fullScreenRef = useRef<HTMLButtonElement>(null);
  const handleRef = useRef<ReturnType<typeof renderCampus>>();

  const [failed, setFailed] = useState(false);
  const [painted, setPainted] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [big, setBig] = useState(false);

  const preset = liveBlueprints(zh)[config.preset]!;
  const activeArea = zone >= 0 ? areas[zone] : undefined;
  const signals = groups ? groups.map((g) => roomSignal(g, zh)) : undefined;
  const liveSeats = Math.min(3, groups?.[0]?.entries[0]?.participantCount ?? 0);

  const latestRef = useRef({ zone, select, signals });
  useEffect(() => {
    latestRef.current = { zone, select, signals };
    if (signals) handleRef.current?.update?.(signals);
  });

  useEffect(() => {
    handleRef.current?.focus(zone);
  }, [zone]);

  useEffect(() => {
    if (failed) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    let disposed = false;
    setPainted(false);
    const onLost = () => {
      if (!disposed) setFailed(true);
    };
    canvas.addEventListener("webglcontextlost", onLost);
    void import("./render")
      .then(({ renderCampus }) => {
        if (disposed || !canvas.parentElement) return;
        const pins = Array.from(canvas.parentElement.querySelectorAll<HTMLElement>(".wx-pin"));
        handleRef.current = renderCampus(canvas, pins, (idx) => latestRef.current.select(idx), {
          preset: config.preset,
          lowPower: config.lowPower,
          personal: mode === "personal",
          stage: 0,
          liveSeats,
          signals: latestRef.current.signals,
        });
        handleRef.current.focus(latestRef.current.zone);
        requestAnimationFrame(() => {
          if (!disposed) setPainted(true);
        });
      })
      .catch(() => {
        if (!disposed) setFailed(true);
      });

    return () => {
      disposed = true;
      canvas.removeEventListener("webglcontextlost", onLost);
      handleRef.current?.dispose();
      handleRef.current = undefined;
    };
  }, [config.preset, config.lowPower, mode, liveSeats, failed, attempt]);

  // Fullscreen keyboard Esc support
  useEffect(() => {
    if (!big) return;
    const toggle = fullScreenRef.current;
    toggle?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setBig(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      toggle?.focus({ preventScroll: true });
    };
  }, [big]);

  return (
    <section
      ref={containerRef}
      data-testid="spatial-campus-panel"
      role={big ? "dialog" : undefined}
      aria-modal={big || undefined}
      aria-label={zh ? "三维团队空间" : "3D Team Space"}
      onKeyDown={(e) => {
        if (zone >= 0 && !big && e.key === "Escape") select(-1);
      }}
      className={cn(
        "flex flex-col overflow-hidden rounded-container border border-border bg-card shadow-sm transition-all duration-slow motion-reduce:transition-none",
        big && "fixed inset-4 z-50 shadow-lg",
      )}
    >
      {/* Minimal Floating 3D Header Bar (4 quiet controls) */}
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle bg-card px-4 py-2.5">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {activeArea && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              data-testid="all-rooms"
              onClick={() => select(-1)}
              className="h-7 gap-1 px-2 text-12"
            >
              <ChevronLeft size={14} aria-hidden="true" />
              <span>{zh ? "全部空间" : "All areas"}</span>
            </Button>
          )}

          {/* Neutral Team / Personal Segmented Switch */}
          <div
            role="group"
            aria-label={zh ? "工作空间视图" : "Workspace view"}
            className="inline-flex items-center gap-0.5 rounded-control bg-muted p-0.5"
          >
            <button
              type="button"
              data-testid="mode-team"
              aria-pressed={mode === "team"}
              onClick={() => onMode("team")}
              className={cn(
                "inline-flex h-7 items-center gap-1 rounded-control px-2.5 text-12 transition-all duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  mode === "team"
                    ? "bg-card font-semibold text-card-foreground shadow-sm dark:bg-popover dark:ring-1 dark:ring-border"
                    : "font-medium text-muted-foreground hover:text-card-foreground",
              )}
            >
              <UsersRound size={13} aria-hidden="true" />
              <span>{zh ? "团队" : "Team"}</span>
            </button>
            <button
              type="button"
              data-testid="mode-personal"
              aria-pressed={mode === "personal"}
              onClick={() => onMode("personal")}
              className={cn(
                "inline-flex h-7 items-center gap-1 rounded-control px-2.5 text-12 transition-all duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                mode === "personal"
                  ? "bg-card font-semibold text-card-foreground shadow-sm dark:bg-popover dark:ring-1 dark:ring-border"
                  : "font-medium text-muted-foreground hover:text-card-foreground",
              )}
            >
              <UserRound size={13} aria-hidden="true" />
              <span>{zh ? "个人" : "Personal"}</span>
            </button>
          </div>

          <button
            type="button"
            data-testid="switch-space"
            aria-haspopup="dialog"
            onClick={onSettings}
            className="inline-flex h-7 items-center gap-1 rounded-control border border-border-subtle bg-card px-2.5 text-12 font-medium text-muted-foreground transition-colors duration-fast hover:border-control-outline hover:bg-muted/50 hover:text-card-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="truncate">{preset.name}</span>
            <ChevronDown size={13} aria-hidden="true" />
          </button>
        </div>

        <div className="flex items-center gap-1">
          <Button
            ref={fullScreenRef}
            type="button"
            variant="ghost"
            size="icon"
            data-testid="expand-map"
            aria-expanded={big}
            aria-label={big ? (zh ? "退出全屏" : "Exit fullscreen") : zh ? "全屏展开" : "Fullscreen"}
            onClick={() => setBig((prev) => !prev)}
            className="h-7 w-7"
          >
            {big ? <Minimize size={14} aria-hidden="true" /> : <Maximize size={14} aria-hidden="true" />}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-testid="close-3d-space"
            onClick={() => {
              setBig(false);
              onClose();
            }}
            className="h-7 gap-1 px-2 text-12"
          >
            <X size={13} aria-hidden="true" />
            <span>{zh ? "收起" : "Close"}</span>
          </Button>
        </div>
      </header>

      {/* Pure 3D WebGL Stage OR Framed Static Scene Fallback (NEVER old list mode!) */}
      <div
        data-testid="team-space"
        className={cn(
          "relative w-full overflow-hidden bg-gradient-to-b from-muted/20 via-muted/35 to-muted/55",
          big ? "min-h-80 flex-1" : "h-80 sm:h-96",
        )}
      >
        {failed ? (
          <div
            data-testid="spatial-webgl-fallback"
            className="relative flex h-full w-full flex-col items-center justify-center gap-4 p-6 text-center"
          >
            <div className="relative h-40 w-full max-w-md overflow-hidden rounded-card border border-border-subtle bg-card shadow-sm">
              <Image
                src={"/images/home/space-" + config.preset + ".webp"}
                width={540}
                height={220}
                alt={preset.name}
                unoptimized
                className="h-full w-full object-cover"
              />
            </div>
            <div className="flex flex-col items-center gap-1" role="status">
              <p className="text-13 font-medium text-card-foreground">
                {zh ? "当前浏览器暂不支持 WebGL 3D 渲染" : "WebGL 3D rendering is unavailable in this browser"}
              </p>
              <p className="text-12 text-muted-foreground">{preset.name} · {preset.detail}</p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="retry-3d"
              onClick={() => {
                setFailed(false);
                setAttempt((n) => n + 1);
              }}
            >
              <RotateCcw size={13} aria-hidden="true" />
              <span>{zh ? "重试 3D" : "Retry 3D"}</span>
            </Button>
          </div>
        ) : (
          <div data-testid="team-map" className="relative h-full w-full">
            <canvas
              ref={canvasRef}
              data-testid="team-canvas"
              aria-label={
                zh ? "三维空间，拖动旋转或点击场景区域定位" : "3D workspace. Drag to rotate or select a room pin."
              }
              className="absolute inset-0 block h-full w-full cursor-grab touch-pan-y active:cursor-grabbing"
            />
            {!painted && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 flex items-center justify-center"
              >
                <span className="rounded-pill border border-border-subtle bg-popover/90 px-3 py-1.5 text-12 text-muted-foreground shadow-sm backdrop-blur-md">
                  {zh ? "正在渲染 3D 空间…" : "Loading 3D workspace…"}
                </span>
              </div>
            )}

            {areas.map((room, i) => {
              const Icon = roomIcons[i]!;
              const selected = zone === i;
              return (
                <button
                  key={room.href}
                  type="button"
                  data-testid={"place-" + i}
                  aria-pressed={selected}
                  title={room.purpose}
                  style={{ left: `${String(i * 30 + 20)}%`, top: "24%" }}
                  onClick={() => select(selected ? -1 : i)}
                  className={cn(
                    "wx-pin absolute inline-flex -translate-x-1/2 -translate-y-full items-center gap-1.5 whitespace-nowrap rounded-control border px-3 py-1.5 text-12 font-medium shadow-sm backdrop-blur-md transition-all duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    selected
                      ? "border-inverse bg-inverse text-inverse-foreground shadow-md"
                      : "border-border bg-popover/95 text-popover-foreground hover:border-control-outline hover:shadow-md",
                  )}
                >
                  <Icon size={14} aria-hidden="true" />
                  <span>{room.name}</span>
                  {config.signals && room.count ? (
                    <span
                      className={cn(
                        "rounded-pill px-1.5 py-0.5 text-10 font-semibold tabular-nums",
                        selected ? "bg-card/20 text-inverse-foreground" : "bg-muted text-muted-foreground",
                      )}
                    >
                      {room.count}
                    </span>
                  ) : null}
                </button>
              );
            })}

            <Button
              type="button"
              variant="outline"
              size="icon"
              data-testid="map-reset"
              aria-label={zh ? "还原视角" : "Reset view"}
              onClick={() => handleRef.current?.focus(zone)}
              className="absolute bottom-3 right-3 h-8 w-8 rounded-control bg-popover/90 shadow-sm backdrop-blur-md"
            >
              <RotateCcw size={14} aria-hidden="true" />
            </Button>
          </div>
        )}
      </div>

      {/* Focused 3D Room Quick Action Bar (only when a room pin is clicked) */}
      {activeArea && (
        <div
          data-testid="room-actions"
          className="flex flex-wrap items-center justify-between gap-3 border-t border-border-subtle bg-card px-4 py-3"
        >
          <div className="flex min-w-0 flex-col gap-0.5" role="status">
            <strong className="text-13 font-semibold text-card-foreground">{activeArea.name}</strong>
            <span className="text-12 text-muted-foreground">{activeArea.purpose}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="ai"
              size="sm"
              data-testid="room-ai"
              onClick={() => {
                setBig(false);
                onDraft(activeArea.prompt);
              }}
            >
              <Sparkles size={13} aria-hidden="true" />
              <span>{activeArea.assist}</span>
            </Button>
            <Button asChild variant="primary" size="sm">
              <Link href={activeArea.href} prefetch={false} data-testid="open-room" onClick={() => setBig(false)}>
                <span>{activeArea.action}</span>
                <ArrowRight size={13} aria-hidden="true" />
              </Link>
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
