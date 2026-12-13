import React from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import {
  RustRenderProfilerHud,
  summarizeRenderProfiler,
} from "../../components/whiteboard/rust-render-profiler-hud";

describe("Round 10: 60fps Rust/WASM Render Engine Profiler & Bottleneck Debugger HUD", () => {
  it("displays 60 FPS green status and compact WASM binary size", () => {
    render(
      <RustRenderProfilerHud
        backend="rust_wasm"
        wasmBytes={33_126}
        lodLevel={0}
        visibleNodes={180}
        culledNodes={9820}
        drawBatches={12}
        samples={[{ cullMs: 1.2, layoutMs: 1.5, batchMs: 2.0, uploadMs: 1.8 }]}
      />,
    );
    expect(screen.getByTestId("rust-profiler-fps").textContent).toContain("60 FPS");
    expect(screen.getByTestId("rust-profiler-size").textContent).toContain("32.3 KB");
    expect(screen.queryByTestId("rust-profiler-bottleneck-alert")).toBeNull();
  });

  it("pinpoints dominant bottleneck phase when frame exceeds 16.67ms budget", () => {
    render(
      <RustRenderProfilerHud
        backend="rust_wasm"
        wasmBytes={33_126}
        lodLevel={2}
        visibleNodes={2400}
        culledNodes={7600}
        drawBatches={480}
        samples={[
          { cullMs: 1.0, layoutMs: 2.0, batchMs: 3.0, uploadMs: 14.5 },
          { cullMs: 1.0, layoutMs: 2.0, batchMs: 3.0, uploadMs: 15.0 },
        ]}
      />,
    );
    const alert = screen.getByTestId("rust-profiler-bottleneck-alert");
    expect(alert.textContent).toContain("upload");
    expect(alert.textContent).toContain("2 dropped");
  });

  it("supports collapse/expand toggle and reset callback", () => {
    const onReset = vi.fn();
    render(
      <RustRenderProfilerHud
        backend="ts_fallback"
        wasmBytes={0}
        lodLevel={1}
        visibleNodes={500}
        culledNodes={500}
        drawBatches={20}
        samples={[]}
        onResetProfiler={onReset}
      />,
    );
    fireEvent.click(screen.getByTestId("rust-profiler-reset"));
    expect(onReset).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId("rust-profiler-toggle"));
    expect(screen.queryByTestId("rust-profiler-lod")).toBeNull();
  });

  it("summarizes empty samples safely at 60 FPS", () => {
    const s = summarizeRenderProfiler([]);
    expect(s.effectiveFps).toBe(60);
    expect(s.meets60Fps).toBe(true);
  });
});
