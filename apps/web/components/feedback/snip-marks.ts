/** Marks use viewport CSS pixels, independent of the crop and its output resolution. */
export type Point = { x: number; y: number };
export type MarkTool = "rect" | "ellipse" | "arrow" | "pen" | "highlight" | "mosaic" | "text";
export type Mark = { tool: MarkTool; points: Point[]; color: string; size: number; text?: string };

export function textSize(size: number) {
  return 12 + size * 3;
}

export function textLineHeight(size: number) {
  return Math.round(textSize(size) * 1.3);
}

export function brushWidth(tool: MarkTool, size: number) {
  if (tool === "highlight") return 6 + size * 4;
  if (tool === "mosaic") return 16 + size * 4;
  return size;
}

// A frozen screenshot owns at most one small texture per brush size. Reusing it
// keeps each brush stroke aligned to the same pixel grid during preview and export.
const mosaics = new WeakMap<HTMLCanvasElement, Map<string, CanvasPattern>>();

function mosaicPaint(ctx: CanvasRenderingContext2D, source: HTMLCanvasElement, scale: number, size: number) {
  const key = `${scale}:${size}`;
  const patterns = mosaics.get(source) ?? new Map<string, CanvasPattern>();
  const cached = patterns.get(key);
  if (cached) return cached;
  const tile = source.ownerDocument.createElement("canvas");
  const block = (4 + size) * scale;
  tile.width = Math.max(1, Math.ceil(source.width / block));
  tile.height = Math.max(1, Math.ceil(source.height / block));
  const sampler = tile.getContext("2d");
  // Opaque fallback if the browser cannot allocate another canvas.
  if (!sampler) return "black";
  sampler.imageSmoothingQuality = "high";
  sampler.drawImage(source, 0, 0, tile.width, tile.height);
  const pattern = ctx.createPattern(tile, "repeat");
  if (!pattern) return "black";
  pattern.setTransform({ a: source.width / scale / tile.width, d: source.height / scale / tile.height });
  patterns.set(key, pattern);
  mosaics.set(source, patterns);
  return pattern;
}

function arrow(ctx: CanvasRenderingContext2D, start: Point, end: Point, size: number) {
  const length = Math.hypot(end.x - start.x, end.y - start.y);
  if (!length) return;
  const head = Math.min(length * 0.7, 6 + size * 3);
  const shaft = Math.min(length * 0.1, size * 0.65);
  ctx.translate(start.x, start.y);
  ctx.rotate(Math.atan2(end.y - start.y, end.x - start.x));
  ctx.moveTo(0, -shaft * 0.35);
  ctx.lineTo(length - head * 0.75, -shaft);
  ctx.lineTo(length - head, -head * 0.48);
  ctx.lineTo(length, 0);
  ctx.lineTo(length - head, head * 0.48);
  ctx.lineTo(length - head * 0.75, shaft);
  ctx.lineTo(0, shaft * 0.35);
  ctx.closePath();
}

// Drawing and hit-testing must agree on curves, arrow heads and hollow shapes.
function trace(ctx: CanvasRenderingContext2D, { tool, size, points }: Mark, start: Point, end: Point) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  ctx.lineJoin = ctx.lineCap = "round";
  ctx.lineWidth = brushWidth(tool, size);
  ctx.beginPath();
  if (tool === "rect") {
    ctx.rect(start.x, start.y, dx, dy);
    return "stroke";
  }
  if (tool === "ellipse") {
    ctx.ellipse(start.x + dx / 2, start.y + dy / 2, Math.abs(dx) / 2, Math.abs(dy) / 2, 0, 0, Math.PI * 2);
    return "stroke";
  }
  if (tool === "arrow") {
    arrow(ctx, start, end, size);
    return "fill";
  }
  if (points.length === 1 || (points.length === 2 && start.x === end.x && start.y === end.y)) {
    ctx.arc(start.x, start.y, ctx.lineWidth / 2, 0, Math.PI * 2);
    return "fill";
  }
  ctx.moveTo(start.x, start.y);
  for (let i = 1; i < points.length - 1; i++) {
    const current = points[i]!;
    const next = points[i + 1]!;
    ctx.quadraticCurveTo(current.x, current.y, (current.x + next.x) / 2, (current.y + next.y) / 2);
  }
  ctx.lineTo(end.x, end.y);
  // A single stroke keeps highlighter joins at the same opacity.
  return "stroke";
}

function textFont(size: number) {
  return `600 ${textSize(size)}px system-ui, sans-serif`;
}

/** The caller sets the transform and clips to the selection. Source stays immutable. */
export function paintMarks(
  ctx: CanvasRenderingContext2D, marks: readonly Mark[], source: HTMLCanvasElement, scale: number,
) {
  for (const mark of marks) {
    const { tool, points, size, color, text } = mark;
    const start = points[0];
    const end = points.at(-1);
    if (!start || !end) continue;
    ctx.save();
    try {
      ctx.fillStyle = ctx.strokeStyle = tool === "mosaic" ? mosaicPaint(ctx, source, scale, size) : color;
      if (tool === "text") {
        ctx.font = textFont(size);
        ctx.textBaseline = "middle";
        ctx.textAlign = "left";
        const height = textLineHeight(size);
        text?.split(/\r?\n/).forEach((line, i) => ctx.fillText(line, start.x, start.y + (i + 0.5) * height));
      } else {
        if (tool === "highlight") ctx.globalAlpha = 0.36;
        if (tool === "mosaic") ctx.imageSmoothingEnabled = false;
        const operation = trace(ctx, mark, start, end);
        ctx[operation]();
      }
    } finally {
      ctx.restore();
    }
  }
}

const eraserRadius = 6;
let hitContext: CanvasRenderingContext2D | null = null;

function hit(ctx: CanvasRenderingContext2D, mark: Mark, { x, y }: Point) {
  const start = mark.points[0];
  const end = mark.points.at(-1);
  if (!start || !end) return false;
  ctx.save();
  try {
    if (mark.tool === "text") {
      ctx.font = textFont(mark.size);
      const height = textLineHeight(mark.size);
      return mark.text?.split(/\r?\n/).some((line, index) => {
        const top = start.y + index * height;
        return line && y >= top - eraserRadius && y <= top + height + eraserRadius
          && x >= start.x - eraserRadius && x <= start.x + ctx.measureText(line).width + eraserRadius;
      });
    }
    const filled = trace(ctx, mark, start, end) === "fill";
    ctx.lineWidth = (filled ? 0 : ctx.lineWidth) + 2 * eraserRadius;
    return (filled && ctx.isPointInPath(x, y)) || ctx.isPointInStroke(x, y);
  } finally {
    ctx.restore();
  }
}

/** Remove only the topmost hit, preserving the previous array for undo. */
export function eraseAt(marks: readonly Mark[], point: Point): Mark[] {
  const next = marks.slice();
  const ctx = hitContext ??= document.createElement("canvas").getContext("2d");
  if (!ctx) return next;
  for (let i = marks.length - 1; i >= 0; i--) {
    if (hit(ctx, marks[i]!, point)) {
      next.splice(i, 1);
      break;
    }
  }
  return next;
}
