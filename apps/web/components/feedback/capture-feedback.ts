import { paintMarks, type Mark } from "./snip-marks";

/** Coordinates in CSS pixels relative to the visible viewport, before device scaling. */
export type CaptureArea = { x: number; y: number; width: number; height: number };

// html2canvas 1.4 rejects modern computed colors (including color-mix results)
// anywhere in the page. Convert those paints to sRGB in its private clone only.
function normalizeColors(doc: Document) {
  const view = doc.defaultView;
  if (!view) return;
  const colors = new Map<string, string>();
  let pixel: CanvasRenderingContext2D | null = null;
  function toRgb(value: string) {
    const cached = colors.get(value);
    if (cached) return cached;
    pixel ??= doc.createElement("canvas").getContext("2d", { willReadFrequently: true });
    if (!pixel) return value;
    pixel.clearRect(0, 0, 1, 1);
    pixel.fillStyle = value;
    pixel.fillRect(0, 0, 1, 1);
    const [r, g, b, a = 255] = pixel.getImageData(0, 0, 1, 1).data;
    const rgb = `rgba(${r}, ${g}, ${b}, ${a / 255})`;
    colors.set(value, rgb);
    return rgb;
  }
  const properties = ["color", "background-color", "background-image", "box-shadow", "text-shadow",
    "border-top-color", "border-right-color", "border-bottom-color", "border-left-color", "text-decoration-color"];
  const changes: Array<() => void> = [];
  doc.querySelectorAll<HTMLElement>("html, body, body *").forEach(element => {
    const style = view.getComputedStyle(element);
    for (const property of properties) {
      const value = style.getPropertyValue(property);
      const normalized = value.replace(/\b(?:color|oklch|oklab|lab|lch)\([^()]*\)/g, toRgb);
      if (normalized !== value) changes.push(() => element.style.setProperty(property, normalized, "important"));
    }
  });
  changes.forEach(apply => apply());
}

// html2canvas treats form controls as single-line native widgets. Let the
// browser lay out their visible text so scrolling and placeholders survive.
function preserveFields(doc: Document) {
  const view = doc.defaultView;
  if (!view) return;
  const fields = 'textarea, input:not([type]), input[type="text"], input[type="search"], input[type="checkbox"]:not(:checked)';
  doc.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(fields).forEach(input => {
    if (!input.offsetWidth || !input.offsetHeight) return;
    const text = doc.createElement("div");
    const style = view.getComputedStyle(input);
    const checkbox = input.type === "checkbox";
    if (checkbox && style.appearance !== "none") return;
    for (const name of Array.from(style)) text.style.setProperty(name, style.getPropertyValue(name));
    text.style.overflow = "hidden";
    if (!checkbox) {
      text.textContent = input.value || input.placeholder;
      if (!input.value) text.style.color = view.getComputedStyle(input, "::placeholder").color;
      if (input.type !== "textarea") {
        text.style.whiteSpace = "pre";
        text.style.lineHeight = Math.max(0, input.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)) + "px";
      }
    }
    const { scrollLeft, scrollTop } = input;
    input.replaceWith(text);
    text.scrollLeft = scrollLeft;
    text.scrollTop = scrollTop;
  });
}

export type SnipFrame = { source: HTMLCanvasElement; scale: number };

/** One local, viewport-sized surface. No sharing session and no intermediate file. */
export async function freezeFeedback(signal: AbortSignal): Promise<SnipFrame> {
  signal.throwIfAborted();
  const { default: html2canvas } = await import("html2canvas");
  signal.throwIfAborted();
  let frame: Element | null = null;
  const scale = Math.min(window.devicePixelRatio, 2);
  const source = await html2canvas(document.documentElement, {
    x: window.scrollX,
    y: window.scrollY,
    width: window.innerWidth,
    height: window.innerHeight,
    scale,
    logging: false,
    useCORS: true,
    imageTimeout: 5000,
    onclone(doc) {
      frame = doc.defaultView?.frameElement ?? null;
      signal.throwIfAborted();
      doc.querySelectorAll<HTMLInputElement>('input[type="password"]').forEach(input => { input.value = ""; });
      normalizeColors(doc);
      preserveFields(doc);
    },
  }).finally(() => frame?.remove()); // The library only cleans up after successful renders.
  signal.throwIfAborted();
  // An image redirected across origins can taint a seemingly successful render.
  // Reject here so the lens and encoder never operate on an unreadable canvas.
  const context = source.getContext("2d");
  if (!context) throw new Error("Canvas unavailable");
  context.getImageData(0, 0, 1, 1);
  return { source, scale };
}

export function pixelBounds(area: CaptureArea, scale: number) {
  const left = Math.floor(area.x * scale);
  const top = Math.floor(area.y * scale);
  const width = Math.max(1, Math.floor((area.x + area.width) * scale) - left);
  const height = Math.max(1, Math.floor((area.y + area.height) * scale) - top);
  return { left, top, width, height };
}

/** Preview and PNG share the exact same crop, pixel rounding and markup renderer. */
export function drawSelection(canvas: HTMLCanvasElement, area: CaptureArea, frame: SnipFrame, marks: readonly Mark[]) {
  const { source, scale } = frame;
  const { left, top, width, height } = pixelBounds(area, scale);
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.drawImage(source, left, top, width, height, 0, 0, width, height);
  ctx.setTransform(scale, 0, 0, scale, -left, -top);
  paintMarks(ctx, marks, source, scale);
}

export async function captureFeedback(
  area: CaptureArea, signal: AbortSignal, frame: SnipFrame, marks: readonly Mark[],
  preview?: HTMLCanvasElement | null,
): Promise<File> {
  signal.throwIfAborted();
  if (area.width <= 0 || area.height <= 0) throw new Error("Empty selection");
  // Encode the visible canvas directly. Redrawing can switch GPU/CPU rasterizers
  // and change antialiasing at the edges of text, strokes and mosaic blocks.
  const canvas = preview ?? document.createElement("canvas");
  if (!preview) drawSelection(canvas, area, frame, marks);
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/png"));
  signal.throwIfAborted();
  if (!blob?.size) throw new Error("Could not encode screenshot");
  return new File([blob], `feedback-${Date.now()}.png`, { type: blob.type });
}
