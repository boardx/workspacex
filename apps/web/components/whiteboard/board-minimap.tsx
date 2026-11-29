"use client";
import { useRef, type PointerEvent } from "react";
import { useI18n } from "@/lib/i18n/provider";
import { BoardMinimapScene } from "./board-minimap-scene";
import type { MinimapObject } from "./board-minimap-geometry";
import type { BoardViewport } from "./fabric/board-fabric-object";
import type { BoardFrameSize } from "./use-board-frame";
import { minimapGeometry, minimapPan, MINIMAP_HEIGHT, MINIMAP_WIDTH } from "./board-minimap-geometry";

const PAN_STEP = 80;
const FAST_PAN_MULTIPLIER = 4;
const panDirection: Record<string, [number, number]> = {
  ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1],
};

export function BoardMinimap({ objects, viewport, frame, onViewportChange }: { objects: readonly MinimapObject[]; viewport: BoardViewport; frame: BoardFrameSize; onViewportChange: (next: BoardViewport) => void }) {
  const { t } = useI18n();
  const map = minimapGeometry(objects, viewport, frame);
  const dragging = useRef<number | null>(null);
  const dragMap = useRef(map);
  const navigate = (event: PointerEvent<SVGSVGElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    onViewportChange(minimapPan({ x: (event.clientX - bounds.left) / bounds.width * MINIMAP_WIDTH, y: (event.clientY - bounds.top) / bounds.height * MINIMAP_HEIGHT }, dragMap.current, viewport, frame));
  };
  return <BoardMinimapScene objects={objects} map={map} data-testid="board-minimap" data-board-minimap-navigation aria-label={t("englishCleanup.boardNavMinimapNavigation")} role="application" tabIndex={0} className="aspect-[3/2] h-auto w-60 max-w-full touch-none rounded-xl border border-border bg-panel-alt outline-none focus-visible:ring-2 focus-visible:ring-ring" onPointerDown={event => { if (event.button !== 0) return; event.stopPropagation(); dragging.current = event.pointerId; dragMap.current = map; event.currentTarget.setPointerCapture?.(event.pointerId); navigate(event); }} onPointerMove={event => { if (dragging.current === event.pointerId) { event.stopPropagation(); navigate(event); } }} onPointerUp={event => { dragging.current = null; event.currentTarget.releasePointerCapture?.(event.pointerId); }} onPointerCancel={() => { dragging.current = null; }} onLostPointerCapture={() => { dragging.current = null; }} onKeyDown={event => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.nativeEvent.isComposing) return;
    const direction = panDirection[event.key];
    if (!direction) return;
    event.preventDefault();
    event.stopPropagation();
    const step = PAN_STEP * (event.shiftKey ? FAST_PAN_MULTIPLIER : 1);
    onViewportChange({ ...viewport, panX: viewport.panX + direction[0] * step, panY: viewport.panY + direction[1] * step });
  }}>
    <rect data-testid="board-minimap-viewport" x={map.visible.x * map.scale + map.offsetX} y={map.visible.y * map.scale + map.offsetY} width={map.visible.width * map.scale} height={map.visible.height * map.scale} fill="currentColor" fillOpacity={0.06} stroke="currentColor" strokeWidth={2} className="text-primary" />
  </BoardMinimapScene>;
}
