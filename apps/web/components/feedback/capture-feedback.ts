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

// The renderer draws a textarea as one line starting at its first character.
// Let the cloned browser layout wrap and clip it to the actual visible lines.
function preserveTextareas(doc: Document) {
  const view = doc.defaultView;
  if (!view) return;
  doc.querySelectorAll("textarea").forEach(input => {
    if (!input.offsetWidth || !input.offsetHeight) return;
    const text = doc.createElement("div");
    const style = view.getComputedStyle(input);
    for (const name of Array.from(style)) text.style.setProperty(name, style.getPropertyValue(name));
    text.style.overflow = "hidden";
    text.textContent = input.value || input.placeholder;
    if (!input.value) text.style.color = view.getComputedStyle(input, "::placeholder").color;
    const { scrollLeft, scrollTop } = input;
    input.replaceWith(text);
    text.scrollLeft = scrollLeft;
    text.scrollTop = scrollTop;
  });
}

/** Render only the confirmed area. No screen-sharing session or intermediate full-screen image. */
export async function captureFeedback(area: CaptureArea, signal: AbortSignal): Promise<File> {
  signal.throwIfAborted();
  if (area.width <= 0 || area.height <= 0) throw new Error("Empty selection");
  const { default: html2canvas } = await import("html2canvas");
  signal.throwIfAborted();
  let frame: Element | null = null;
  const canvas = await html2canvas(document.documentElement, {
    x: window.scrollX + area.x,
    y: window.scrollY + area.y,
    width: area.width,
    height: area.height,
    scale: Math.min(window.devicePixelRatio, 2),
    logging: false,
    useCORS: true,
    onclone(doc) {
      frame = doc.defaultView?.frameElement ?? null;
      signal.throwIfAborted();
      doc.querySelectorAll<HTMLInputElement>('input[type="password"]').forEach(input => { input.value = ""; });
      normalizeColors(doc);
      preserveTextareas(doc);
    },
  }).finally(() => frame?.remove()); // The library only cleans up after successful renders.
  signal.throwIfAborted();
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/png"));
  signal.throwIfAborted();
  if (!blob?.size) throw new Error("Could not encode screenshot");
  return new File([blob], `feedback-${Date.now()}.png`, { type: blob.type });
}
