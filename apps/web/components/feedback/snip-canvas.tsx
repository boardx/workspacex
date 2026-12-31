"use client";

import * as React from "react";
import { drawSelection, type CaptureArea, type SnipFrame } from "./capture-feedback";
import { type Mark, type Point } from "./snip-marks";
import styles from "./snip.module.css";

export function FrozenPage({ frame }: { frame: SnipFrame }) {
  const holder = React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    const { source } = frame;
    source.style.cssText = "width:100%;height:100%;display:block";
    holder.current?.replaceChildren(source);
    return () => source.remove();
  }, [frame]);
  return <div aria-hidden className="pointer-events-none absolute inset-0" ref={holder} data-testid="feedback-screenshot-frame" />;
}

export function MarkPreview({ area, frame, marks, layer }: {
  area: CaptureArea; frame: SnipFrame; marks: readonly Mark[];
  layer: React.RefObject<HTMLCanvasElement>;
}) {
  React.useLayoutEffect(() => {
    if (layer.current) drawSelection(layer.current, area, frame, marks);
  }, [area, frame, marks, layer]);
  return <canvas ref={layer} aria-hidden className="pointer-events-none absolute inset-0 h-full w-full" />;
}

// A 23 × 15 source-pixel grid. Keep the cursor's exact sample centered, even at a viewport edge.
export function SnipLens({ frame, point }: { frame: SnipFrame; point: Point }) {
  const lens = React.useRef<HTMLCanvasElement>(null);
  const label = React.useRef<HTMLElement>(null);
  const swatch = React.useRef<HTMLSpanElement>(null);
  React.useLayoutEffect(() => {
    const ctx = lens.current?.getContext("2d", { willReadFrequently: true });
    if (!ctx || !label.current || !swatch.current) return;
    const { scale, source } = frame;
    const x = Math.min(source.width - 1, Math.floor(point.x * scale));
    const y = Math.min(source.height - 1, Math.floor(point.y * scale));
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, 138, 90);
    ctx.drawImage(source, x - 11, y - 7, 23, 15, 0, 0, 138, 90);
    const channels = ctx.getImageData(69, 45, 1, 1).data;
    const hex = "#" + Array.from(channels.slice(0, 3), n => n.toString(16).padStart(2, "0")).join("").toUpperCase();
    label.current.textContent = hex;
    swatch.current.style.background = hex;
    ctx.fillStyle = "rgba(24,128,255,.38)";
    ctx.fillRect(66, 0, 6, 90);
    ctx.fillRect(0, 42, 138, 6);
    ctx.strokeStyle = "white";
    ctx.strokeRect(65.5, 41.5, 7, 7);
    ctx.strokeStyle = "black";
    ctx.strokeRect(64.5, 40.5, 9, 9);
  }, [frame, point]);
  const left = point.x + 175 < window.innerWidth ? point.x + 24 : point.x - 164;
  const top = point.y + 150 < window.innerHeight ? point.y + 24 : point.y - 142;
  return (
    <div className={styles.lens} style={{ left: Math.max(4, left), top: Math.max(4, top) }} data-testid="feedback-screenshot-lens" aria-hidden>
      <canvas width={138} height={90} ref={lens} />
      <footer><span ref={swatch} /><code ref={label} /></footer>
    </div>
  );
}
