const WIDTH = 196;
const HEIGHT = 132;

/** Keep a small browser-local copy rather than attaching previews to the shared document. */
export function boardFileFrame(source: CanvasImageSource, width: number, height: number) {
  if (!(width > 0 && height > 0)) return null;
  const scale = Math.min(WIDTH / width, HEIGHT / height, 1);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export function boardFileExcerptFrame(text: string, landscape: boolean) {
  if (!text.trim()) return null;
  const canvas = document.createElement("canvas");
  canvas.width = landscape ? WIDTH : 112;
  canvas.height = HEIGHT;
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.fillStyle = "#FFFFFF";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = "#27272A";
  context.font = "9px sans-serif";
  let y = 18;
  for (const paragraph of text.split("\n").slice(0, 15)) {
    let line = "";
    for (const char of Array.from(paragraph.slice(0, 300))) {
      if (context.measureText(line + char).width > canvas.width - 24) {
        context.fillText(line, 12, y);
        y += 13;
        if (y >= canvas.height - 6) return canvas;
        line = "";
      }
      line += char;
    }
    context.fillText(line, 12, y);
    y += 13;
    if (y >= canvas.height - 6) break;
  }
  return canvas;
}
