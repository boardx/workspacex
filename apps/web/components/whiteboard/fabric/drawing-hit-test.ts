import { rotatedGeometryCorners, scenePointFromLocal } from "@repo/whiteboard-core";
import { drawingPointBounds } from "../drawing-coordinate-space";
import type { BoardFabricObject } from "./board-fabric-object";
type Point = { x: number; y: number };
function pointDistance(point: Point, from: Point, to: Point): number {
  const dx = to.x-from.x, dy = to.y-from.y, length = dx*dx+dy*dy;
  const ratio = length ? Math.max(0, Math.min(1, ((point.x-from.x)*dx+(point.y-from.y)*dy)/length)) : 0;
  return Math.hypot(point.x-from.x-ratio*dx, point.y-from.y-ratio*dy);
}
function segmentDistance(a: Point, b: Point, c: Point, d: Point): number {
  const cross = (p: Point, q: Point, r: Point) => (q.x-p.x)*(r.y-p.y)-(q.y-p.y)*(r.x-p.x);
  const abC = cross(a,b,c), abD = cross(a,b,d), cdA = cross(c,d,a), cdB = cross(c,d,b);
  if (abC*abD < 0 && cdA*cdB < 0) return 0;
  return Math.min(pointDistance(a,c,d), pointDistance(b,c,d), pointDistance(c,a,b), pointDistance(d,a,b));
}
/** Hit actual vector ink in scene coordinates. The eraser cannot target other object kinds. */
export function drawingEraserTargets(objects: Iterable<BoardFabricObject>, points: readonly Point[], width: number): string[] {
  if (points.length < 2) return [];
  const swipe = drawingPointBounds(points);
  const eraserSegments = points.slice(1).map((to, index) => ({ from: points[index]!, to }));
  const result: string[] = [];
  for (const object of objects) {
    if (object.kind !== "drawing" || object.hidden || object.locked || object.boardContent?.type !== "drawing") continue;
    const strokes = object.boardContent.strokes;
    const ink = strokes.filter(stroke => stroke.tool !== "eraser" && stroke.points.length > 1);
    if (!ink.length) continue;
    const bounds = drawingPointBounds(strokes.flatMap(stroke => stroke.points));
    const scaleX = object.geometry.width / bounds.width, scaleY = object.geometry.height / bounds.height;
    const scale = Math.max(scaleX, scaleY);
    const frame = drawingPointBounds(rotatedGeometryCorners(object.geometry));
    // Use the same maximum scene radius as the exact segment test. The padded
    // bounds include ink beyond the transformed frame and the eraser tip.
    const padding = (width + ink.reduce((max, stroke) => Math.max(max, stroke.width), 0) * scale) / 2 + 1e-9;
    if (swipe.x > frame.x + frame.width + padding || swipe.x + swipe.width < frame.x - padding ||
        swipe.y > frame.y + frame.height + padding || swipe.y + swipe.height < frame.y - padding) continue;
    const toScene = (point: Point) => scenePointFromLocal(object.geometry, { x: (point.x-bounds.x)*scaleX, y: (point.y-bounds.y)*scaleY });
    const hit = ink.some(stroke => {
      const radius = (width + stroke.width * scale) / 2;
      let from = toScene(stroke.points[0]!);
      for (let index = 1; index < stroke.points.length; index++) {
        const to = toScene(stroke.points[index]!);
        if (eraserSegments.some(eraser => segmentDistance(from, to, eraser.from, eraser.to) <= radius)) return true;
        from = to;
      }
      return false;
    });
    if (hit) result.push(object.id);
  }
  return result;
}
