"use client";

import React, { useMemo, useState } from "react";

export type RenderProfilerBottleneck = "none" | "cull" | "layout" | "batch" | "upload";

export interface RenderProfilerFrameSample {
  cullMs: number;
  layoutMs: number;
  batchMs: number;
  uploadMs: number;
}

export interface RustRenderProfilerHudProps {
  backend: "rust_wasm" | "ts_fallback";
  wasmBytes: number;
  lodLevel: 0 | 1 | 2;
  visibleNodes: number;
  culledNodes: number;
  drawBatches: number;
  samples: readonly RenderProfilerFrameSample[];
  onResetProfiler?: () => void;
}

export interface RenderProfilerSummary {
  avgFrameMs: number;
  effectiveFps: number;
  droppedFrames: number;
  dominantBottleneck: RenderProfilerBottleneck;
  meets60Fps: boolean;
}

export function summarizeRenderProfiler(
  samples: readonly RenderProfilerFrameSample[],
): RenderProfilerSummary {
  if (samples.length === 0) {
    return {
      avgFrameMs: 0,
      effectiveFps: 60,
      droppedFrames: 0,
      dominantBottleneck: "none",
      meets60Fps: true,
    };
  }

  let sumTotal = 0;
  let sumCull = 0;
  let sumLayout = 0;
  let sumBatch = 0;
  let sumUpload = 0;
  let droppedFrames = 0;

  for (const s of samples) {
    const total = Math.max(0, s.cullMs + s.layoutMs + s.batchMs + s.uploadMs);
    sumTotal += total;
    sumCull += Math.max(0, s.cullMs);
    sumLayout += Math.max(0, s.layoutMs);
    sumBatch += Math.max(0, s.batchMs);
    sumUpload += Math.max(0, s.uploadMs);
    if (total > 16.6667) {
      droppedFrames += 1;
    }
  }

  const avgFrameMs = Math.round((sumTotal / samples.length) * 100) / 100;
  const effectiveFps =
    avgFrameMs <= 16.6667 ? 60 : Math.max(1, Math.round((1000 / avgFrameMs) * 10) / 10);

  let dominantBottleneck: RenderProfilerBottleneck = "none";
  if (droppedFrames > 0) {
    if (sumUpload >= sumBatch && sumUpload >= sumLayout && sumUpload >= sumCull) {
      dominantBottleneck = "upload";
    } else if (sumBatch >= sumLayout && sumBatch >= sumCull) {
      dominantBottleneck = "batch";
    } else if (sumLayout >= sumCull) {
      dominantBottleneck = "layout";
    } else {
      dominantBottleneck = "cull";
    }
  }

  return {
    avgFrameMs,
    effectiveFps,
    droppedFrames,
    dominantBottleneck,
    meets60Fps: droppedFrames === 0,
  };
}

export function RustRenderProfilerHud({
  backend,
  wasmBytes,
  lodLevel,
  visibleNodes,
  culledNodes,
  drawBatches,
  samples,
  onResetProfiler,
}: RustRenderProfilerHudProps) {
  const [expanded, setExpanded] = useState(true);
  const summary = useMemo(() => summarizeRenderProfiler(samples), [samples]);
  const wasmKb = Math.round((wasmBytes / 1024) * 10) / 10;

  return (
    <aside
      aria-label="Rust 60fps Render Engine Profiler"
      data-testid="rust-profiler-hud"
      className="flex flex-col gap-2 rounded-lg border border-border bg-card p-3 text-xs text-foreground"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-foreground">
            {backend === "rust_wasm" ? "Rust/WASM Engine" : "TS Fallback Engine"}
          </span>
          <span
            data-testid="rust-profiler-fps"
            className={
              summary.meets60Fps
                ? "rounded-full bg-muted px-2 py-0.5 font-medium text-success"
                : "rounded-full bg-muted px-2 py-0.5 font-medium text-warning"
            }
          >
            {summary.effectiveFps} FPS ({summary.avgFrameMs}ms)
          </span>
          <span data-testid="rust-profiler-size" className="text-muted-foreground">
            {wasmKb} KB
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid="rust-profiler-toggle"
            aria-expanded={expanded}
            onClick={() => setExpanded((prev) => !prev)}
            className="rounded border border-border bg-muted px-2 py-0.5 text-foreground hover:bg-card transition-colors"
          >
            {expanded ? "Collapse" : "Inspect"}
          </button>
          <button
            type="button"
            data-testid="rust-profiler-reset"
            onClick={() => onResetProfiler?.()}
            className="rounded border border-border bg-muted px-2 py-0.5 text-foreground hover:bg-card transition-colors"
          >
            Reset
          </button>
        </div>
      </div>

      {expanded && (
        <div className="flex flex-col gap-1.5 border-t border-border pt-2">
          <div className="flex flex-wrap items-center gap-3 text-muted-foreground">
            <span>Visible: {visibleNodes}</span>
            <span>Culled: {culledNodes}</span>
            <span>Batches: {drawBatches}</span>
            <span data-testid="rust-profiler-lod">LOD Tier: {lodLevel}</span>
          </div>

          {summary.dominantBottleneck !== "none" && (
            <div
              data-testid="rust-profiler-bottleneck-alert"
              className="rounded border border-border bg-muted px-2.5 py-1.5 text-warning"
            >
              Bottleneck detected in {summary.dominantBottleneck} phase ({summary.droppedFrames} dropped frame(s)).
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
