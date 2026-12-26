import { Point, type Canvas } from "fabric";
import { boardWheelDelta } from "./fabric-input";

type Gesture = Event & { scale?: number; clientX?: number; clientY?: number };

/** Chat and whiteboard share the same physical input, but own different zoom limits and view state. */
export function bindFabricViewportGestures(
  canvas: Canvas,
  host: HTMLElement,
  options: {
    clampZoom: (zoom: number) => number;
    beforeChange?: () => void;
    onChange: (zoom: number, source: "wheel" | "pan") => void;
  },
) {
  const zoomAt = (event: Gesture, zoom: number) => {
    const bounds = canvas.upperCanvasEl.getBoundingClientRect();
    const x = typeof event.clientX === "number" ? event.clientX - bounds.left : bounds.width / 2;
    const y = typeof event.clientY === "number" ? event.clientY - bounds.top : bounds.height / 2;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const next = options.clampZoom(zoom);
    options.beforeChange?.();
    canvas.zoomToPoint(new Point(x, y), next);
    options.onChange(next, "wheel");
  };

  // WKWebView reports scale relative to the start, not the previous sample.
  let base: number | null = null;
  const start = (event: Event) => {
    event.preventDefault();
    base = canvas.getZoom();
  };
  const change = (event: Gesture) => {
    event.preventDefault();
    const { scale } = event;
    if (typeof scale !== "number" || !Number.isFinite(scale) || scale <= 0) return;
    base ??= canvas.getZoom();
    zoomAt(event, base * scale);
  };
  const reset = () => { base = null; };
  const win = host.ownerDocument.defaultView;
  host.addEventListener("gesturestart", start, { passive: false });
  host.addEventListener("gesturechange", change, { passive: false });
  host.addEventListener("gestureend", reset);
  win?.addEventListener("blur", reset);

  const detachWheel = canvas.on("mouse:wheel", ({ e }) => {
    e.preventDefault();
    e.stopPropagation();
    const delta = boardWheelDelta(e, canvas.getHeight());
    if (!delta) return;
    if (delta.zoom) {
      // Chromium/WebView2 synthesize small Ctrl+wheel deltas for a pinch.
      if (base === null) zoomAt(e, canvas.getZoom() * Math.pow(e.ctrlKey ? 0.99 : 0.998, delta.y));
      return;
    }
    options.beforeChange?.();
    const transform = [...canvas.viewportTransform] as typeof canvas.viewportTransform;
    transform[4] -= delta.x;
    transform[5] -= delta.y;
    canvas.setViewportTransform(transform);
    options.onChange(canvas.getZoom(), "pan");
  });

  return () => {
    detachWheel?.();
    host.removeEventListener("gesturestart", start);
    host.removeEventListener("gesturechange", change);
    host.removeEventListener("gestureend", reset);
    win?.removeEventListener("blur", reset);
  };
}
