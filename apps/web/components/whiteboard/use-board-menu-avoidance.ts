"use client";

import { createContext, useCallback, useContext, useLayoutEffect, useRef, type Ref, type RefObject } from "react";
import { revealBoardContent, type BoardFitInsets } from "./board-chrome-fit";
import { boardAnchoredMenuPosition } from "./board-menu-position";
import type { BoardViewport } from "./fabric/board-fabric-object";

type Bounds = Pick<DOMRectReadOnly, "left" | "right" | "top" | "bottom">;
type Register = (node: HTMLElement, attached: boolean) => void;
type Menu = {
  x: number;
  y: number;
  reserved?: boolean;
  original?: { maxHeight: string; maxWidth: string; overflowY: string };
  hidden?: boolean;
};
const SPACE = 8;
const CHROME = "[data-board-chrome], [data-board-selection-toolbar]";

export const BoardMenuPlacementContext = createContext<Register | undefined>(undefined);

export function useBoardMenuRef<T extends HTMLElement>(ref?: Ref<T>, owner?: Register) {
  const scope = useContext(BoardMenuPlacementContext);
  const register = owner ?? scope;
  const current = useRef<T | null>(null);
  return useCallback((node: T | null) => {
    if (current.current) register?.(current.current, false);
    current.current = node;
    if (typeof ref === "function") ref(node);
    else if (ref) (ref as { current: T | null }).current = node;
    if (node) register?.(node, true);
  }, [ref, register]);
}

const overlaps = (a: Bounds, b: Bounds) =>
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

function shift(node: HTMLElement, menu: Menu, x: number, y: number) {
  if (Math.abs(x - menu.x) < 0.005 && Math.abs(y - menu.y) < 0.005) return;
  menu.x = x;
  menu.y = y;
  node.style.translate = x || y ? `${x}px ${y}px` : "";
}

function hide(node: HTMLElement, menu: Menu, hidden: boolean) {
  if (Boolean(menu.hidden) === hidden) return;
  menu.hidden = hidden;
  if (hidden) node.setAttribute("data-board-menu-positioning", "");
  else node.removeAttribute("data-board-menu-positioning");
}

function restore(node: HTMLElement, menu: Menu) {
  shift(node, menu, 0, 0);
  hide(node, menu, false);
  if (menu.original) {
    node.style.maxHeight = menu.original.maxHeight;
    node.style.maxWidth = menu.original.maxWidth;
    node.style.overflowY = menu.original.overflowY;
    menu.original = undefined;
    menu.reserved = undefined;
  }
}

/** Menus keep their normal position whenever their full footprint clears the selection. */
export function useBoardMenuAvoidance(
  editor: RefObject<HTMLElement>,
  selection: Bounds | undefined,
  viewport: BoardViewport,
  insets: BoardFitInsets,
  setViewport: (next: BoardViewport) => void,
): Register {
  const options = useRef({ selection, viewport, insets, setViewport });
  const menus = useRef(new Map<HTMLElement, Menu>());
  const poll = useRef({ request: () => {}, observe: (_node: HTMLElement) => {}, unobserve: (_node: HTMLElement) => {} });

  const update = useCallback(() => {
    if (!menus.current.size) return;
    const host = editor.current;
    const { selection: world, viewport, insets, setViewport } = options.current;
    if (!host || !world) {
      for (const [node, menu] of menus.current) restore(node, menu);
      return;
    }
    const frame = host.getBoundingClientRect();
    const screen = host.querySelector("[data-board-selection-bounds]")?.getBoundingClientRect();
    if (!screen || !frame.width || !frame.height) return;
    const visible = {
      left: Math.max(0, frame.left), top: Math.max(0, frame.top),
      right: Math.min(frame.right, window.innerWidth), bottom: Math.min(frame.bottom, window.innerHeight),
    };
    const obstacles = Array.from(host.querySelectorAll(CHROME));
    for (const [node, menu] of menus.current) {
      if (!node.isConnected || node.getAttribute("data-state") === "closed") continue;
      if (node.hasAttribute("data-board-menu-overlays-selection")) {
        restore(node, menu);
        continue;
      }
      let bounds = node.getBoundingClientRect();
      if (bounds.width < 2 || bounds.height < 2) continue;
      const base = { left: bounds.left - menu.x, top: bounds.top - menu.y,
        right: bounds.right - menu.x, bottom: bounds.bottom - menu.y };
      if (!menu.reserved) {
        if (!overlaps(base, screen)) {
          shift(node, menu, 0, 0);
          continue;
        }
        if (!overlaps(bounds, screen) && bounds.left >= visible.left && bounds.right <= visible.right &&
          bounds.top >= visible.top && bounds.bottom <= visible.bottom) continue;
        const chrome = obstacles.filter(obstacle => obstacle !== node && !node.contains(obstacle))
          .map(obstacle => obstacle.getBoundingClientRect()).filter(rect => rect.width && rect.height);
        const free = boardAnchoredMenuPosition(base, screen, visible,
          { width: bounds.width, height: bounds.height }, "above", chrome);
        if (free && free.height >= bounds.height && free.width >= bounds.width) {
          shift(node, menu, free.left - base.left,
            (free.side === "above" ? free.top - free.height : free.top) - base.top);
          continue;
        }
        menu.original = { maxHeight: node.style.maxHeight, maxWidth: node.style.maxWidth, overflowY: node.style.overflowY };
        menu.reserved = true;
      }
      // Reserve a scrollable strip at the bottom of the usable canvas and fit
      // the selection in the rest of the board. This also works for a selection
      // that originally filled the viewport or was mostly outside it.
      const left = visible.left + SPACE;
      const right = visible.right - SPACE;
      const canvasTop = Math.max(visible.top + SPACE, frame.top + insets.top);
      const canvasBottom = Math.min(visible.bottom - SPACE, frame.bottom - insets.bottom);
      const hasCanvasSpace = canvasBottom - canvasTop >= 96;
      const top = hasCanvasSpace ? canvasTop : visible.top + SPACE;
      const bottom = hasCanvasSpace ? canvasBottom : visible.bottom - SPACE;
      const areaHeight = Math.max(2, bottom - top);
      const maxHeight = Math.max(1, Math.floor(areaHeight * 0.5));
      const maxWidth = Math.max(1, Math.floor(right - left));
      if (node.style.maxWidth !== `${maxWidth}px`) node.style.maxWidth = `${maxWidth}px`;
      if (node.style.maxHeight !== `${maxHeight}px`) node.style.maxHeight = `${maxHeight}px`;
      if (node.style.overflowY !== "auto") node.style.overflowY = "auto";
      bounds = node.getBoundingClientRect();
      const x = Math.max(left, Math.min(right - bounds.width, base.left));
      const y = bottom - bounds.height;
      shift(node, menu, menu.x + x - bounds.left, menu.y + y - bounds.top);
      const placed = node.getBoundingClientRect();
      const obscured = overlaps(placed, screen);
      hide(node, menu, obscured);
      if (!obscured) continue;
      const newBottom = placed.top - frame.top - SPACE;
      const fit = revealBoardContent(viewport, frame, world, {
        left: left - frame.left,
        right: frame.right - right,
        top: Math.min(top - frame.top, newBottom - 1),
        bottom: frame.height - newBottom,
      });
      // If the board is already at its minimum zoom, keep the visible part of
      // an oversized selection above the strip instead of centering it across it.
      const panY = Math.min(fit.panY, newBottom - world.bottom * fit.zoom);
      if (fit.zoom !== viewport.zoom || fit.panX !== viewport.panX || panY !== viewport.panY) {
        setViewport({ ...fit, panY, fitMode: "none" });
        return;
      }
    }
  }, [editor]);

  useLayoutEffect(() => {
    options.current = { selection, viewport, insets, setViewport };
    update();
  }, [insets, selection, setViewport, update, viewport]);

  useLayoutEffect(() => {
    let queued = false;
    let disposed = false;
    const request = () => {
      if (queued || disposed) return;
      queued = true;
      queueMicrotask(() => {
        queued = false;
        if (!disposed) update();
      });
    };
    const sizes = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(request);
    const positions = new MutationObserver(request);
    const observe = (node: HTMLElement) => {
      sizes?.observe(node);
      positions.observe(node, { attributes: true, attributeFilter: ["style", "data-state"] });
      const wrapper = node.closest("[data-radix-popper-content-wrapper]");
      if (wrapper) positions.observe(wrapper, { attributes: true, attributeFilter: ["style"] });
    };
    const reobserve = () => {
      positions.disconnect();
      for (const node of menus.current.keys()) observe(node);
    };
    poll.current = { request, observe, unobserve: node => { sizes?.unobserve?.(node); reobserve(); } };
    for (const node of menus.current.keys()) observe(node);
    if (editor.current) sizes?.observe(editor.current);
    window.addEventListener("scroll", request, true);
    window.addEventListener("resize", request);
    return () => {
      disposed = true;
      sizes?.disconnect();
      positions.disconnect();
      window.removeEventListener("scroll", request, true);
      window.removeEventListener("resize", request);
    };
  }, [editor, update]);

  return useCallback((node, attached) => {
    if (attached) {
      menus.current.set(node, { x: 0, y: 0 });
      node.setAttribute("data-board-menu-managed", "");
      poll.current.observe(node);
    } else {
      const menu = menus.current.get(node);
      if (menu) restore(node, menu);
      menus.current.delete(node);
      node.removeAttribute("data-board-menu-managed");
      poll.current.unobserve(node);
    }
    poll.current.request();
  }, []);
}
