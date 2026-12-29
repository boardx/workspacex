"use client";

/**
 * 侧栏的拖拽把手 —— 鼠标能拖，键盘也能调。
 *
 * ## 为什么是 `role="separator"` 而不是一个 `<button>`
 *
 * WAI-ARIA 的 **window splitter** 模式：分隔条自身就是控件，带
 * `aria-valuenow/valuemin/valuemax` 与 `aria-orientation`。做成按钮的话，
 * 屏幕阅读器读到的是「按钮」而不是「当前 288，可调范围 240–720」——用户无从知道
 * 自己在调什么、调到哪了。键盘用户拿到的是同一件能力，不是一个降级替代品。
 *
 * ## 判据不在这里
 *
 * 夹取边界、指针→宽度、按键→宽度全部在 `lib/chat-workbench/panel-width.ts`（纯函数、
 * 有逐字单测）。这个组件只负责把事件接上去——jsdom 里模拟真实拖拽不可靠，
 * 把判断放进纯函数才判得动。
 */
import * as React from "react";
import {
  PANEL_WIDTH_MAX, PANEL_WIDTH_MIN, widthFromDrag, widthFromKey, type PanelPixelRange,
} from "@/lib/chat-workbench/panel-width";
import { cn } from "@/lib/utils";

export function PanelResizeHandle({
  edge, width, onWidthChange, onWidthPreview, onResetWidth, label, hint, limits, className, controls, pixels, percentage, testId = "panel-resize-handle",
}: {
  /** 把手贴在面板的哪条边上。右栏是 `left`（往左拖变宽）。 */
  readonly edge: "left" | "right";
  readonly width: number;
  readonly onWidthChange: (width: number) => void;
  /** Pixel panels can opt into pointer previews. Keyboard changes still commit immediately. */
  readonly onWidthPreview?: (width: number | null) => void;
  readonly label: string;
  readonly hint?: string;
  readonly limits?: { min: string; max: string };
  readonly onResetWidth?: (reset: number) => void;
  readonly pixels?: PanelPixelRange;
  readonly className?: string;
  readonly controls?: string;
  readonly testId?: string;
  readonly percentage?: {
    readonly min: number;
    readonly max: number;
    readonly reset: number;
    readonly containerWidth: () => number;
  };
}): React.JSX.Element {
  const dragRef = React.useRef<{ pointerId: number; startX: number; startWidth: number; initialWidth: number; preview?: number; containerWidth: number } | null>(null);
  const [dragging, setDragging] = React.useState(false);
  const [focused, setFocused] = React.useState(false);
  const hintId = React.useId();
  const boundary = pixels && limits
    ? width <= pixels.min ? limits.min : width >= pixels.max ? limits.max : ""
    : "";
  const viewport = (): number | undefined => (typeof window === "undefined" ? undefined : window.innerWidth);

  const clampPercentage = (value: number) => percentage
    ? Math.min(percentage.max, Math.max(percentage.min, value))
    : value;

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>): void => {
    // 只接主键/主触点；右键与多指不该改布局
    if (event.button !== 0 || dragRef.current !== null) return;
    dragRef.current = { pointerId: event.pointerId, startX: event.clientX, startWidth: width, initialWidth: width, containerWidth: percentage?.containerWidth() ?? 0 };
    // 捕获指针：拖到面板外面、拖过其它元素都继续算这次拖拽
    event.currentTarget.setPointerCapture(event.pointerId);
    if (pixels) {
      // Focus the active splitter so Escape can cancel without closing the pane.
      event.currentTarget.focus({ preventScroll: true });
      setDragging(true);
    }
    event.preventDefault();
  };
  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>): void => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (percentage) {
      if (drag.containerWidth <= 0) return;
      const delta = (event.clientX - drag.startX) * (edge === "right" ? 1 : -1);
      onWidthChange(clampPercentage(drag.startWidth + 100 * delta / drag.containerWidth));
      return;
    }
    const next = widthFromDrag(edge, drag.startWidth, drag.startX, event.clientX, viewport(), pixels);
    // Re-anchor at the limits so reversing the pointer immediately moves the divider.
    if (pixels && (next === pixels.min || next === pixels.max)) {
      drag.startX = event.clientX;
      drag.startWidth = next;
    }
    if (pixels && onWidthPreview) {
      drag.preview = next;
      onWidthPreview(next);
    } else onWidthChange(next);
  };
  const finishDrag = (node: HTMLDivElement, pointerId: number, cancelled: boolean): void => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== pointerId) return;
    dragRef.current = null;
    if (pixels && onWidthPreview) {
      onWidthPreview(null);
      if (!cancelled && drag.preview !== undefined && drag.preview !== drag.initialWidth) {
        onWidthChange(drag.preview);
      }
    } else if (pixels && cancelled) onWidthChange(drag.initialWidth);
    if (pixels) setDragging(false);
    if (node.hasPointerCapture(pointerId)) node.releasePointerCapture(pointerId);
  };
  const endDrag = (event: React.PointerEvent<HTMLDivElement>): void => {
    finishDrag(event.currentTarget, event.pointerId, event.type !== "pointerup");
  };
  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    if (pixels && event.key === "Escape" && dragRef.current) {
      event.preventDefault();
      event.stopPropagation();
      finishDrag(event.currentTarget, dragRef.current.pointerId, true);
      return;
    }
    let next = widthFromKey(edge, width, event.key, event.shiftKey, viewport(), pixels);
    if (percentage) {
      const direction = edge === "right" ? 1 : -1;
      switch (event.key) {
        case "ArrowLeft": next = width - direction * (event.shiftKey ? 5 : 1); break;
        case "ArrowRight": next = width + direction * (event.shiftKey ? 5 : 1); break;
        case "Home": next = percentage.min; break;
        case "End": next = percentage.max; break;
        case "Enter":
        case " ": next = percentage.reset; break;
        default: next = null;
      }
    }
    if (next === null) return;   // 认不出的按键：不拦默认行为（Tab 还要能走出去）
    event.preventDefault();
    if (onResetWidth && (event.key === "Enter" || event.key === " ")) onResetWidth(next);
    else onWidthChange(clampPercentage(next));
  };

  return (<>
    <div
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={label}
      aria-controls={controls}
      title={hint ?? label}
      aria-describedby={pixels && hint ? hintId : undefined}
      onFocus={limits ? () => setFocused(true) : undefined}
      onBlur={limits ? () => setFocused(false) : undefined}
      aria-valuenow={Math.round(width)}
      aria-valuemin={percentage?.min ?? pixels?.min ?? PANEL_WIDTH_MIN}
      aria-valuemax={percentage?.max ?? pixels?.max ?? PANEL_WIDTH_MAX}
      aria-valuetext={percentage ? `${Math.round(width)}%` : pixels ? `${Math.round(width)} px` : undefined}
      data-testid={testId}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onLostPointerCapture={endDrag}
      onKeyDown={onKeyDown}
      // 双击回默认宽度——和键盘的 Enter/Space 同一个动作，鼠标用户也该有
      onDoubleClick={() => { (onResetWidth ?? onWidthChange)(percentage?.reset ?? widthFromKey(edge, width, "Enter", false, viewport(), pixels) ?? width); }}
      className={cn(
        // The hit area extends beyond the visible edge.
        "group absolute inset-y-0 z-10 w-2 cursor-col-resize touch-none",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        edge === "left" ? "-left-0.5" : "-right-0.5",
        limits && "cursor-ew-resize",
        className,
      )}
    >
      <span
        aria-hidden
        className={cn("absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-transparent transition-colors duration-fast group-hover:bg-ring group-focus-visible:bg-ring",
          limits && "w-0.5 group-focus:bg-ring", dragging && "bg-ring")}
      />
      {controls && <span aria-hidden className={cn(
        "pointer-events-none absolute left-1/2 top-1/2 h-6 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-border transition-colors duration-fast group-hover:bg-ring group-focus-visible:bg-ring",
        pixels && "h-8 group-hover:h-10 group-focus-visible:h-10",
        dragging && "h-10 bg-ring",
      )} />}
      {pixels && <span data-testid="panel-width-hint" aria-hidden className={cn(
        "pointer-events-none absolute top-1/2 -translate-y-1/2 whitespace-nowrap rounded-control bg-foreground px-2 py-1 text-12 tabular-nums text-background",
        edge === "left" ? "right-4" : "left-4",
        !dragging && "hidden group-hover:block group-focus-visible:block",
      )}>
        {Math.round(width)} px{boundary && ` · ${boundary}`}
        {hint && <span className="mt-1 hidden w-52 whitespace-normal group-focus-visible:block">{hint}</span>}
      </span>}
    </div>
    {pixels && hint && <span id={hintId} className="sr-only">{hint}</span>}
    {limits && <span role="status" className="sr-only" data-testid="panel-width-boundary">
      {(focused || dragging) && boundary}
    </span>}
  </>);
}
