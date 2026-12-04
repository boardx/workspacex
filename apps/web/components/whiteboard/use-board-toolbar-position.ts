"use client";

import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { BOARD_POPOVER_WIDTH, boardAnchoredMenuPosition } from "./board-menu-position";
import type { BoardViewport } from "./fabric/board-fabric-object";

type Geometry = { x: number; y: number; width: number; height: number };
type Rect = Geometry;
type Size = { width: number; height: number };
type ToolbarSize = Size & { expandedHeight?: number };
const EDGE = 16;
const HEADER = 72;
const DOCK = 112;
const GAP = 12;
const INSPECTOR_MENU_SPACE = 112;
const MIN_INSPECTOR_HEIGHT = 160;

export function projectBoardToolbarGeometry(geometry: Geometry, viewport: BoardViewport): Rect {
  return {
    x: geometry.x * viewport.zoom + viewport.panX,
    y: geometry.y * viewport.zoom + viewport.panY,
    width: geometry.width * viewport.zoom,
    height: geometry.height * viewport.zoom,
  };
}

const edges = ({ x, y, width, height }: Rect) => ({ left: x, right: x + width, top: y, bottom: y + height });

const overlapArea = (a: Rect, b: Rect) => Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));

/** Geometry, obstacles and returned style all use the toolbar's offset-parent coordinates. */
export function boardToolbarPosition(geometry: Geometry, viewport: BoardViewport, windowSize: Size, toolbarSize: ToolbarSize, chrome: readonly Rect[] = []): CSSProperties {
  const maxWidth = Math.max(1, windowSize.width - EDGE * 2);
  const width = Math.min(toolbarSize.width, maxWidth);
  const height = Math.min(toolbarSize.expandedHeight ?? toolbarSize.height, Math.max(1, windowSize.height - EDGE * 2));
  const minTop = Math.min(HEADER, Math.max(EDGE, windowSize.height - height - EDGE));
  const maxTop = Math.max(minTop, windowSize.height - DOCK - height);
  const object = projectBoardToolbarGeometry(geometry, viewport);
  const centered = object.x + (object.width - width) / 2;
  const clamp = (x: number, y: number): Rect => ({ x: Math.max(EDGE, Math.min(windowSize.width - width - EDGE, x)), y: Math.max(minTop, Math.min(maxTop, y)), width, height });
  const preferred = clamp(centered, object.y - height - GAP >= minTop ? object.y - height - GAP : object.y + object.height + GAP);
  const candidates = [preferred, clamp(centered, object.y + object.height + GAP), clamp(object.x + object.width + GAP, object.y), clamp(object.x - width - GAP, object.y)];
  // Every obstacle edge contributes a candidate. This handles chrome relocation and
  // font/viewport changes without duplicating control dimensions in the layout model.
  const anchors = [...candidates];
  for (const obstacle of chrome) {
    for (const point of anchors) {
      candidates.push(clamp(obstacle.x + obstacle.width + GAP, point.y), clamp(obstacle.x - width - GAP, point.y), clamp(point.x, obstacle.y + obstacle.height + GAP), clamp(point.x, obstacle.y - height - GAP));
    }
  }
  candidates.push(clamp(EDGE, minTop), clamp(windowSize.width - width - EDGE, minTop), clamp(EDGE, maxTop), clamp(windowSize.width - width - EDGE, maxTop));
  const score = (rect: Rect) => ({ chrome: chrome.reduce((sum, obstacle) => sum + overlapArea(rect, obstacle), 0), object: overlapArea(rect, object), distance: Math.hypot(rect.x - preferred.x, rect.y - preferred.y) });
  candidates.sort((a, b) => { const sa = score(a), sb = score(b); return sa.chrome - sb.chrome || sa.object - sb.object || sa.distance - sb.distance; });
  const position = candidates[0]!;
  const submenuSpace = width + BOARD_POPOVER_WIDTH + GAP > maxWidth ? INSPECTOR_MENU_SPACE : 0;
  if (toolbarSize.expandedHeight && (submenuSpace > 0 || overlapArea(position, object) > 0)) {
    const selection = edges(object);
    const available = boardAnchoredMenuPosition(selection, selection, {
      left: 0, right: windowSize.width, top: minTop - EDGE, bottom: windowSize.height - DOCK + EDGE,
    }, { width, height }, "above", chrome.map(edges));
    if (available && available.height >= Math.min(MIN_INSPECTOR_HEIGHT, height)) {
      // Leave room for a scrollable submenu on the same side of the object
      // when the viewport cannot fit the inspector and a submenu side by side.
      const fittedHeight = Math.min(available.height,
        Math.max(MIN_INSPECTOR_HEIGHT, available.maxHeight - submenuSpace));
      return {
        left: available.left,
        top: available.side === "above" ? available.top - fittedHeight : available.top,
        maxWidth,
        maxHeight: fittedHeight,
      };
    }
  }
  return { left: position.x, top: position.y, maxWidth, maxHeight: Math.max(1, windowSize.height - minTop - EDGE) };
}

export function useBoardToolbarPosition(geometry: Geometry | undefined, viewport: BoardViewport, controlLayoutKey?: string) {
  const ref = useRef<HTMLElement>(null);
  const [measurement, setMeasurement] = useState({
    windowSize: { width: 1024, height: 768 }, toolbarSize: { width: 640, height: 54 } as ToolbarSize, chrome: [] as Rect[],
  });
  const lastMeasurement = useRef(measurement);
  const { windowSize, toolbarSize, chrome } = measurement;
  useLayoutEffect(() => {
    const update = () => {
      const parent = ref.current?.offsetParent ?? ref.current?.closest('[data-testid="collaborative-editor"]');
      const frame = parent?.getBoundingClientRect();
      // A window resize can fire before the offset parent has reflowed. Clamp
      // to the currently visible window as well as observing the parent itself.
      const size = {
        width: Math.min(frame?.width || window.innerWidth, Math.max(1, window.innerWidth - Math.max(0, frame?.left ?? 0))),
        height: Math.min(frame?.height || window.innerHeight, Math.max(1, window.innerHeight - Math.max(0, frame?.top ?? 0))),
      };
      const controlRoot = ref.current?.closest('[data-testid="collaborative-editor"]') ?? parent;
      const controls = controlLayoutKey ? Array.from(controlRoot?.querySelectorAll<HTMLElement>("[data-testid^='board-connector-handle-'][data-handle-kind]") ?? []) : [];
      const boundsInFrame = [...Array.from(document.querySelectorAll<HTMLElement>("[data-board-chrome]")), ...controls].map((element) => { const rect = element.getBoundingClientRect(); return { x: rect.left - (frame?.left ?? 0), y: rect.top - (frame?.top ?? 0), width: rect.width, height: rect.height }; }).filter((rect) => rect.width > 0 && rect.height > 0);
      const panel = ref.current;
      const bounds = panel?.getBoundingClientRect();
      const expandedHeight = panel?.dataset.expanded === "true"
        ? Number.parseFloat(panel.style.getPropertyValue("--board-inspector-height")) || undefined : undefined;
      const previous = lastMeasurement.current;
      const toolbar = bounds && bounds.width > 0 && bounds.height > 0 ? bounds : previous.toolbarSize;
      // This layout effect also runs after its own update so a keyed toolbar can rebind.
      // Compare before dispatch: a queued no-op can still schedule another layout pass.
      if (previous.windowSize.width === size.width && previous.windowSize.height === size.height &&
        previous.toolbarSize.width === toolbar.width && previous.toolbarSize.height === toolbar.height && previous.toolbarSize.expandedHeight === expandedHeight &&
        previous.chrome.length === boundsInFrame.length && previous.chrome.every((rect, index) => {
          const next = boundsInFrame[index]!;
          return rect.x === next.x && rect.y === next.y && rect.width === next.width && rect.height === next.height;
        })) return;
      const next = { windowSize: size, toolbarSize: { width: toolbar.width, height: toolbar.height, expandedHeight }, chrome: boundsInFrame };
      lastMeasurement.current = next;
      setMeasurement(next);
    };
    update();
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(update) : null;
    if (ref.current) observer?.observe(ref.current);
    const parent = ref.current?.offsetParent ?? ref.current?.closest('[data-testid="collaborative-editor"]');
    if (parent instanceof Element) observer?.observe(parent);
    document.querySelectorAll("[data-board-chrome]").forEach((element) => observer?.observe(element));
    if (controlLayoutKey) (ref.current?.closest('[data-testid="collaborative-editor"]') ?? ref.current?.offsetParent)?.querySelectorAll("[data-testid^='board-connector-handle-'][data-handle-kind]").forEach(element => observer?.observe(element));
    window.addEventListener("resize", update);
    return () => { observer?.disconnect(); window.removeEventListener("resize", update); };
    // The ref can move to a newly keyed object toolbar while hasGeometry stays
    // true. Rebind after commit so its real dimensions replace the prior node's.
  });
  return { ref, style: geometry ? boardToolbarPosition(geometry, viewport, windowSize, toolbarSize, chrome) : undefined };
}
