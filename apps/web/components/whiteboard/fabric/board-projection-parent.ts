import { Rect, type FabricObject } from "fabric";
import type { BoardFabricObject } from "./board-fabric-object";

const panelClips = new WeakMap<FabricObject, Rect>();

/** Shared interactive/offscreen panel clipping; never stored in canonical data. */
export function applyBoardParentClip(projected: FabricObject, parent: BoardFabricObject | undefined): void {
  if (parent?.kind !== "panel" || !parent.panel?.clipContent) {
    if (projected.clipPath) projected.set({ clipPath: undefined });
    panelClips.delete(projected);
    return;
  }
  const { x, y, width, height, rotation } = parent.geometry;
  const current = panelClips.get(projected);
  if (current && projected.clipPath === current && current.left === x && current.top === y
    && current.width === width && current.height === height && current.angle === rotation) return;
  const clip = new Rect({ left: x, top: y, width, height, angle: rotation, originX: "left", originY: "top", absolutePositioned: true });
  panelClips.set(projected, clip);
  projected.set({ clipPath: clip });
}
