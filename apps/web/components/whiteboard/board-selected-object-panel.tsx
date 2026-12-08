"use client";

import { useBoardMenuRef } from "./use-board-menu-avoidance";
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode, type KeyboardEvent, type CSSProperties, type Ref } from "react";
import { ChevronDown, MoveDiagonal2, SlidersHorizontal, X, MoveHorizontal, MoveVertical, RotateCcw, RectangleHorizontal, RectangleVertical } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { BOARD_MENU_SURFACE, BOARD_TOOLBAR_FOCUS } from "./board-menu-appearance";
import type { WhiteboardGeometry, WhiteboardObject } from "@repo/whiteboard-core";

const WIDTH_MIN = 288;
const WIDTH_MAX = 640;
const HEIGHT_MIN = 288;
const HEIGHT_MAX = 960;
const RESIZE_STEP = 24;
const dimensions: ReadonlyArray<[keyof WhiteboardGeometry, string]> = [["x", "X"], ["y", "Y"], ["width", "宽度"], ["height", "高度"], ["rotation", "旋转"]];

function GeometryField({ name, label, value, readOnly, onCommit }: { name: keyof WhiteboardGeometry; label: string; value: number; readOnly: boolean; onCommit: (value: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  useEffect(() => { if (readOnly) setDraft(null); }, [readOnly]);
  const commit = () => {
    if (draft === null) return;
    setDraft(null);
    if (readOnly || draft.trim() === "") return;
    const parsed = Number(draft);
    if (Number.isFinite(parsed) && parsed !== value) onCommit(parsed);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key !== "Enter" && event.key !== "Escape") return;
    if (event.key === "Escape" && draft === null) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Escape") setDraft(null);
    else commit();
  };
  const Icon = { x: MoveHorizontal, y: MoveVertical, width: RectangleHorizontal, height: RectangleVertical, rotation: RotateCcw }[name];
  return <label className="flex items-center gap-1 text-muted-foreground" title={label}>
    <Icon aria-hidden className="size-4 shrink-0" />
    <Input data-testid={"board-inspector-geometry-" + name} aria-label={label} type="number" step={name === "rotation" ? 1 : 8} disabled={readOnly}
      value={draft ?? String(value)} onChange={event => setDraft(event.currentTarget.value)} onBlur={commit} onKeyDown={onKeyDown}
      className="h-9 text-13 text-foreground focus-visible:ring-2 focus-visible:ring-ring" />
  </label>;
}

function ResizeReadout({ value, className }: { value: number; className: string }) {
  return <span aria-hidden="true" data-board-inspector-size-value className={cn("pointer-events-none invisible absolute z-10 whitespace-nowrap rounded-md border border-border bg-popover px-2 py-1 text-11 font-medium tabular-nums text-popover-foreground shadow-sm group-focus-visible:visible group-hover:visible group-active:visible", className)}>
    {Math.round(value)} px
  </span>;
}

interface BoardSelectedObjectPanelProps {
  title: string;
  typeLabel: string;
  object: WhiteboardObject;
  readOnly: boolean;
  onClose: () => void;
  onGeometryChange: (geometry: WhiteboardGeometry) => void;
  panelRef?: Ref<HTMLElement>;
  floatingStyle?: CSSProperties;
  compactActions?: ReactNode;
  collapsedControls?: boolean;
  expandRequest?: number;
  footerActions?: ReactNode;
  children: ReactNode;
  className?: string;
}

/** Resizable, scrollable inspector keeps selection controls in one predictable place. */
export function BoardSelectedObjectPanel({ title, typeLabel, object, readOnly, onClose, onGeometryChange, panelRef, floatingStyle, compactActions, collapsedControls = true, expandRequest = 0, footerActions, children,className }: BoardSelectedObjectPanelProps) {
  const [expanded, setExpanded] = useState(false);
  const expandControl = useRef<HTMLButtonElement>(null);
  const collapseControl = useRef<HTMLButtonElement>(null);
  const scrollContent = useRef<HTMLDivElement>(null);
  const geometryDetails = useRef<HTMLDetailsElement>(null);
  const inspectorMemory = useRef<{ objectId: string; scrollTop: number; geometryOpen: boolean } | null>(null);
  const returnToggleFocus = useRef(false);
  useLayoutEffect(() => {
    const memory = inspectorMemory.current;
    if (memory && memory.objectId !== object.id) inspectorMemory.current = null;
    else if (expanded && memory && scrollContent.current && geometryDetails.current) {
      geometryDetails.current.open = memory.geometryOpen;
      scrollContent.current.scrollTop = memory.scrollTop;
    }
    if (!returnToggleFocus.current) return;
    returnToggleFocus.current = false;
    (expanded ? collapseControl : expandControl).current?.focus({ preventScroll: true });
  }, [expanded, object.id]);
  const toggleExpanded = (next: boolean) => {
    if (!next && scrollContent.current && geometryDetails.current) inspectorMemory.current = {
      objectId: object.id,
      scrollTop: scrollContent.current.scrollTop,
      geometryOpen: geometryDetails.current.open,
    };
    returnToggleFocus.current = true;
    setExpanded(next);
  };
  const [width, setWidth] = useState(320);
  const [height, setHeight] = useState(440);
  useEffect(() => { if (expandRequest > 0) setExpanded(true); }, [expandRequest]);
  const [bounds, setBounds] = useState({ width: 1024, height: 768 });
  useEffect(() => {
    const frame = panelRef && "current" in panelRef ? panelRef.current?.closest<HTMLElement>('[data-testid="collaborative-editor"]') : null;
    const update = () => {
      const rect = frame?.getBoundingClientRect();
      setBounds({ width: rect?.width || window.innerWidth, height: rect?.height || window.innerHeight });
    };
    update();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    if (frame) observer?.observe(frame);
    window.addEventListener("resize", update);
    return () => { observer?.disconnect(); window.removeEventListener("resize", update); };
  }, [panelRef]);
  const maxWidth = Math.min(WIDTH_MAX, Math.max(1, bounds.width - 32));
  const minWidth = Math.min(WIDTH_MIN, maxWidth);
  const maxHeight = Math.min(HEIGHT_MAX, Math.max(1, Math.round(bounds.height * 0.8)));
  const minHeight = Math.min(HEIGHT_MIN, maxHeight);
  const fittedWidth = Math.min(width, maxWidth);
  const requestedHeight = Math.min(height, maxHeight);
  const fittedHeight = typeof floatingStyle?.maxHeight === "number"
    ? Math.min(requestedHeight, floatingStyle.maxHeight) : requestedHeight;
  const responsiveFloatingStyle = expanded && floatingStyle ? {
    ...floatingStyle,
    left: typeof floatingStyle.left === "number" ? Math.max(16, Math.min(bounds.width - fittedWidth - 16, floatingStyle.left)) : floatingStyle.left,
    top: typeof floatingStyle.top === "number" ? Math.max(16, Math.min(bounds.height - fittedHeight - 16, floatingStyle.top)) : floatingStyle.top,
  } : floatingStyle;
  const drag = useRef<{ pointerX: number; pointerY: number; width: number; height: number; axis: "x" | "y" } | null>(null);
  const resizeStart = (event: PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    drag.current = { pointerX: event.clientX, pointerY: event.clientY, width: fittedWidth, height: fittedHeight, axis: "x" };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const resizeMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    if (drag.current.axis === "x") {
      setWidth(Math.max(minWidth, Math.min(maxWidth, drag.current.width + drag.current.pointerX - event.clientX)));
    } else {
      setHeight(Math.max(minHeight, Math.min(maxHeight, drag.current.height + event.clientY - drag.current.pointerY)));
    }
  };
  const resizeEnd = () => { drag.current = null; };
  const resizeKey = (event: KeyboardEvent<HTMLDivElement>, axis: "x" | "y") => {
    const decrease = axis === "x" ? "ArrowLeft" : "ArrowUp";
    const increase = axis === "x" ? "ArrowRight" : "ArrowDown";
    if (![decrease, increase, "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    const [current, min, max] = axis === "x" ? [fittedWidth, minWidth, maxWidth] : [fittedHeight, minHeight, maxHeight];
    const size = event.key === "Home" ? min : event.key === "End" ? max : Math.max(min, Math.min(max, current + (event.key === increase ? RESIZE_STEP : -RESIZE_STEP)));
    if (axis === "x") setWidth(size);
    else setHeight(size);
  };
  const setGeometryField = (key: keyof WhiteboardGeometry, value: number) => {
    const next = { ...object.geometry, [key]: key === "width" || key === "height" ? Math.max(24, value) : value };
    onGeometryChange(next);
  };

  const menuRef = useBoardMenuRef(panelRef);
  return <aside ref={menuRef} data-testid="board-context-toolbar" data-board-selection-toolbar data-board-selected-object-panel="true" data-expanded={expanded} aria-label={`${typeLabel}${expanded ? "属性" : "快捷工具"}`} className={cn(BOARD_MENU_SURFACE, BOARD_TOOLBAR_FOCUS, expanded ? "absolute z-40 flex h-[min(var(--board-inspector-height),var(--board-inspector-max-height))] max-h-[var(--board-inspector-max-height)] w-[min(var(--board-inspector-width),var(--board-inspector-max-width))] flex-col overflow-clip max-sm:w-[min(var(--board-inspector-width),var(--board-inspector-max-width))]" : "absolute z-40 w-fit max-w-[min(27rem,calc(100vw-2rem))] overflow-hidden px-1",className)} style={expanded ? { ...responsiveFloatingStyle, "--board-inspector-width": `${fittedWidth}px`, "--board-inspector-height": `${requestedHeight}px`, "--board-inspector-max-width": `${maxWidth}px`, "--board-inspector-max-height": `${maxHeight}px` } as CSSProperties : responsiveFloatingStyle}>
    {!expanded ? <div className="flex min-h-[44px] max-w-full items-center gap-0.5 overflow-hidden">
      <div className="min-w-0 flex-1 overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">{compactActions ?? <span role="img" aria-label={typeLabel} className="grid size-11 place-items-center text-card-foreground"><SlidersHorizontal aria-hidden className="size-5" /></span>}</div>
      {collapsedControls ? <><Button type="button" variant="ghost" size="icon" className="min-h-11 min-w-11" ref={expandControl} data-testid="board-inspector-expand" aria-label={`编辑${typeLabel}属性`} title="打开详细属性" aria-expanded={false} onClick={() => toggleExpanded(true)}><SlidersHorizontal className="h-4 w-4" /></Button>
      <Button type="button" variant="ghost" size="icon" className="min-h-11 min-w-11" data-testid="board-inspector-close" aria-label="取消选择" onClick={onClose}><X className="h-4 w-4" /></Button></> : null}
    </div> : <>
    <div className="flex min-h-12 shrink-0 items-center justify-between gap-3 border-b border-border/70 px-3">
      <div className="flex items-center"><SlidersHorizontal aria-hidden className="size-5 text-card-foreground" /><h2 className="sr-only">{title || "未命名对象"}</h2></div>
      <div className="flex items-center gap-0.5"><Button type="button" variant="ghost" size="icon" className="h-8 w-8" ref={collapseControl} data-testid="board-inspector-collapse" aria-label="收起属性" title="收起属性" onClick={() => toggleExpanded(false)}><ChevronDown className="h-4 w-4" /></Button><Button type="button" variant="ghost" size="icon" className="h-8 w-8" data-testid="board-inspector-close" aria-label="取消选择" onClick={onClose}><X className="h-4 w-4" /></Button></div>
    </div>
    <div ref={scrollContent} className="mb-6 min-h-0 flex-1 space-y-3 overflow-y-auto border-b border-border/70 p-3 pl-4" data-testid="board-inspector-scroll-content">
      <fieldset disabled={readOnly} className="min-w-0 space-y-4 disabled:text-muted-foreground"><legend className="sr-only">对象编辑属性</legend>{children}</fieldset>
      <details ref={geometryDetails} data-testid="board-inspector-geometry" className="group rounded-lg border border-border/70">
        <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-3 rounded-lg px-3 py-2 transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden"><span className="flex items-center gap-2"><MoveDiagonal2 aria-hidden className="size-4 text-card-foreground" /><span className="sr-only">位置与尺寸</span></span><span className="flex items-center gap-1.5 text-10 tabular-nums text-muted-foreground">X {Math.round(object.geometry.x)} · Y {Math.round(object.geometry.y)}<ChevronDown aria-hidden="true" className="h-3.5 w-3.5 shrink-0 transition-transform group-open:rotate-180" /></span></summary>
        <div aria-label="位置与尺寸" className="grid grid-cols-2 gap-2 border-t border-border p-3">
        {dimensions.map(([key, label]) => <GeometryField key={object.id + ":" + key} name={key} label={label} value={object.geometry[key]} readOnly={readOnly} onCommit={value => setGeometryField(key, value)} />)}
        </div>
      </details>
      {footerActions ? <div data-testid="board-inspector-footer-actions">{footerActions}</div> : null}
    </div>
    <div role="separator" aria-label="调整属性面板宽度" aria-orientation="vertical" aria-valuemin={minWidth} aria-valuemax={maxWidth} aria-valuenow={Math.round(fittedWidth)} aria-valuetext={Math.round(fittedWidth) + " 像素"} tabIndex={0} data-testid="board-inspector-resize" onPointerDown={resizeStart} onPointerMove={resizeMove} onPointerUp={resizeEnd} onPointerCancel={resizeEnd} onLostPointerCapture={resizeEnd} onKeyDown={event => resizeKey(event, "x")} className="group absolute bottom-6 left-0 top-16 z-10 flex w-3 cursor-ew-resize touch-none items-center justify-center rounded-full bg-transparent transition-colors hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><span className="h-8 w-0.5 rounded-full bg-border/60" /><ResizeReadout value={fittedWidth} className="left-4 top-1/2 -translate-y-1/2" /></div>
    <div role="separator" aria-label="调整属性面板高度" aria-orientation="horizontal" aria-valuemin={minHeight} aria-valuemax={maxHeight} aria-valuenow={Math.round(fittedHeight)} aria-valuetext={Math.round(fittedHeight) + " 像素"} tabIndex={0} data-testid="board-inspector-resize-height" onPointerDown={(event) => { event.preventDefault(); drag.current = { pointerX: event.clientX, pointerY: event.clientY, width: fittedWidth, height: fittedHeight, axis: "y" }; event.currentTarget.setPointerCapture(event.pointerId); }} onPointerMove={resizeMove} onPointerUp={resizeEnd} onPointerCancel={resizeEnd} onLostPointerCapture={resizeEnd} onKeyDown={event => resizeKey(event, "y")} className="group absolute bottom-0 left-1/2 z-10 flex h-6 w-20 -translate-x-1/2 cursor-ns-resize touch-none items-center justify-center rounded-full bg-transparent transition-colors hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><span className="h-1 w-10 rounded-full bg-border" /><ResizeReadout value={fittedHeight} className="bottom-0 left-full ml-2" /></div>
    </>}
  </aside>;
}
