import type { Group } from "fabric";

/** Keep ink outside the canonical vector frame inside its isolated cache. */
export function preserveDrawingInkCache(group: Group): void {
  const original = group._getCacheCanvasDimensions;
  // Drawing paths are immutable children in their pinned local frame. A changed
  // stroke rebuilds the drawing projection, while pan/zoom only rescale this cache.
  let inkWidth = 0, inkHeight = 0;
  for (const child of group.getObjects()) {
    const center = child.getRelativeCenterPoint();
    inkWidth = Math.max(inkWidth, 2 * Math.abs(center.x) + child.width * child.scaleX);
    inkHeight = Math.max(inkHeight, 2 * Math.abs(center.y) + child.height * child.scaleY);
  }
  group._getCacheCanvasDimensions = function () {
    const dimensions = original.call(this);
    const extraX = Math.max(0, inkWidth - this.width) * dimensions.zoomX;
    const extraY = Math.max(0, inkHeight - this.height) * dimensions.zoomY;
    return { ...dimensions, width: Math.ceil(dimensions.width + extraX), height: Math.ceil(dimensions.height + extraY), x: dimensions.x + extraX, y: dimensions.y + extraY };
  };
}
