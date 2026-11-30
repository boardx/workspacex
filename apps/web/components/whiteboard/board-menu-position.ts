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
