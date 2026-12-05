/** CSS viewport coordinates shared by creation panels and their parent buttons. */
export function boardMenuPosition(anchor: Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom' | 'width'>, preferredWidth: number, viewport: { width: number; height: number }, gap = 8, parentTop = anchor.top) {
  const margin = 16;
  const width = Math.max(1, Math.min(preferredWidth, viewport.width - margin * 2));
  return {
    left: Math.max(margin, Math.min(viewport.width - width - margin, anchor.left + anchor.width / 2 - width / 2)),
    bottom: viewport.height - parentTop + gap,
    width,
    maxHeight: Math.max(44, parentTop - gap - margin),
  };
}

type Bounds = Pick<DOMRectReadOnly, "left" | "right" | "top" | "bottom">;
type Side = "above" | "below" | "left" | "right";
type Candidate = {
  left: number;
  top: number;
  width: number;
  maxHeight: number;
  side: Side;
  height: number;
  distance: number;
  parentDistance: number;
};

export const BOARD_POPOVER_WIDTH = 320;
const PANEL_GAP = 8;
const PANEL_MARGIN = 16;
const MIN_SCROLLABLE_HEIGHT = 80;

export function boardAnchoredMenuPosition(
  trigger: Bounds,
  parent: Bounds,
  viewport: Bounds,
  size: { width: number; height: number },
  preferred: Exclude<Side, "below">,
  chrome: readonly Bounds[],
  selection?: Bounds,
  { preferFullHeight = false }: { preferFullHeight?: boolean } = {},
) {
  const frame = {
    left: viewport.left + PANEL_MARGIN, right: viewport.right - PANEL_MARGIN,
    top: viewport.top + PANEL_MARGIN, bottom: viewport.bottom - PANEL_MARGIN,
  };
  const width = Math.max(1, Math.min(size.width, frame.right - frame.left));
  const sides: Side[] = [preferred, "above", "below", "left", "right"];
  const regions: Record<Side, Bounds> = {
    above: { ...frame, bottom: Math.min(frame.bottom, parent.top - PANEL_GAP) },
    below: { ...frame, top: Math.max(frame.top, parent.bottom + PANEL_GAP) },
    left: { ...frame, right: Math.min(frame.right, parent.left - PANEL_GAP) },
    right: { ...frame, left: Math.max(frame.left, parent.right + PANEL_GAP) },
  };

  const findPosition = (obstacles: readonly Bounds[]) => {
    const candidates: Candidate[] = [];
    for (const side of new Set(sides)) {
      const region = regions[side];
      if (region.right - region.left < width || region.bottom <= region.top) continue;

      const clampLeft = (x: number) => Math.max(region.left, Math.min(region.right - width, x));
      const positions = new Set([clampLeft(trigger.left), clampLeft(trigger.right - width),
        ...obstacles.flatMap(rect => [clampLeft(rect.left - width), clampLeft(rect.right)])]);

      for (const left of positions) {
        // Sweep the vertical space available at this horizontal position. Each
        // gap can fit a full menu or a scrollable one on a short viewport.
        const blockers = obstacles.filter(rect => rect.left < left + width && rect.right > left &&
          rect.top < region.bottom && rect.bottom > region.top).sort((a, b) => a.top - b.top);
        const gaps = [];
        let start = region.top;
        for (const obstacle of blockers) {
          if (obstacle.top > start) gaps.push({ start, end: obstacle.top });
          start = Math.max(start, obstacle.bottom);
        }
        if (start < region.bottom) gaps.push({ start, end: region.bottom });

        for (const { start, end } of gaps) {
          const maxHeight = end - start;
          const height = Math.min(size.height, maxHeight);
          if (height < 2) continue;
          const top = side === "above" ? end - height : Math.max(start, Math.min(end - height, trigger.top));
          const distance = Math.hypot(
            Math.max(left - trigger.right, trigger.left - left - width, 0),
            Math.max(top - trigger.bottom, trigger.top - top - height, 0),
          );
          const parentDistance = Math.hypot(
            Math.max(left - parent.right, parent.left - left - width, 0),
            Math.max(top - parent.bottom, parent.top - top - height, 0),
          );
          candidates.push({ left, top: side === "above" ? top + height : top, width, maxHeight, side, height, distance, parentDistance });
        }
      }
    }

    const isUsable = (candidate: Candidate) => candidate.height >= Math.min(MIN_SCROLLABLE_HEIGHT, size.height);
    const nearToolbar = (candidate: Candidate) => isUsable(candidate) && candidate.parentDistance <= 24;
    const nearTrigger = (candidate: Candidate) => isUsable(candidate) && candidate.distance <= 24;
    const fullHeight = (candidate: Candidate) => preferFullHeight && candidate.height >= size.height;
    return candidates.sort((a, b) => Number(fullHeight(b)) - Number(fullHeight(a)) ||
      Number(nearToolbar(b)) - Number(nearToolbar(a)) ||
      Number(nearTrigger(b)) - Number(nearTrigger(a)) ||
      b.height - a.height ||
      a.parentDistance - b.parentDistance ||
      (nearTrigger(a) ? sides.indexOf(a.side) - sides.indexOf(b.side) : 0) ||
      a.distance - b.distance ||
      Math.abs(a.left - trigger.left) - Math.abs(b.left - trigger.left))[0];
  };

  const clear = findPosition(selection ? [...chrome, selection] : chrome);
  if (clear && clear.height >= Math.min(MIN_SCROLLABLE_HEIGHT, size.height)) return clear;

  // In an almost fully covered viewport, keep the toolbar clear and give
  // the controls usable space even if part of the selection sits behind them.
  const usable = selection ? findPosition(chrome) : clear;
  if (usable && usable.height >= Math.min(MIN_SCROLLABLE_HEIGHT, size.height)) return usable;
  return findPosition([]) ?? usable ?? clear;
}

/** Merge layout invalidations into a single measured update before the next paint. */
export function scheduleBoardMenuPosition(update: () => void) {
  let frame: number | null = null;
  return {
    request() {
      if (frame !== null) return;
      frame = requestAnimationFrame(() => {
        frame = null;
        update();
      });
    },
    cancel() {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null;
    },
  };
}
