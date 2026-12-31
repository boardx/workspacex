"use client";

import * as React from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Check, Loader2, Maximize, RotateCcw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/provider";
import { cn } from "@/lib/utils";
import type { CaptureArea } from "./capture-feedback";

const handles = {
  nw: "left-0 top-0 cursor-nwse-resize",
  n: "left-1/2 top-0 cursor-ns-resize",
  ne: "left-full top-0 cursor-nesw-resize",
  e: "left-full top-1/2 cursor-ew-resize",
  se: "left-full top-full cursor-nwse-resize",
  s: "left-1/2 top-full cursor-ns-resize",
  sw: "left-0 top-full cursor-nesw-resize",
  w: "left-0 top-1/2 cursor-ew-resize",
};
type Handle = keyof typeof handles;
type Point = { x: number; y: number };
type Drag = {
  id: number;
  start: Point;
  area: CaptureArea | null;
  mode: "draw" | "move" | Handle;
};

function clamp(value: number, max: number) {
  return Math.max(0, Math.min(value, max));
}

function moveArea(area: CaptureArea, dx: number, dy: number): CaptureArea {
  return {
    ...area,
    x: clamp(area.x + dx, window.innerWidth - area.width),
    y: clamp(area.y + dy, window.innerHeight - area.height),
  };
}

// Use the original edges for each move. Dragging a handle past its opposite edge flips the selection.
function dragArea({ start, mode, area }: Drag, point: Point): CaptureArea {
  const dx = point.x - start.x;
  const dy = point.y - start.y;
  if (mode === "move" && area) return moveArea(area, dx, dy);
  let left = start.x, top = start.y, right = point.x, bottom = point.y;
  if (area && mode !== "draw") {
    left = area.x + (mode.includes("w") ? dx : 0);
    right = area.x + area.width + (mode.includes("e") ? dx : 0);
    top = area.y + (mode.includes("n") ? dy : 0);
    bottom = area.y + area.height + (mode.includes("s") ? dy : 0);
  }
  left = clamp(left, window.innerWidth);
  right = clamp(right, window.innerWidth);
  top = clamp(top, window.innerHeight);
  bottom = clamp(bottom, window.innerHeight);
  return {
    x: Math.min(left, right), y: Math.min(top, bottom),
    width: Math.abs(right - left), height: Math.abs(bottom - top),
  };
}

function point(event: React.PointerEvent): Point {
  return { x: Math.round(event.clientX), y: Math.round(event.clientY) };
}

export function FeedbackSnippingOverlay({ onCancel, onConfirm, onRestoreFocus, saving }: {
  onCancel: () => void;
  onConfirm: (area: CaptureArea) => void;
  onRestoreFocus: () => void;
  saving: boolean;
}) {
  const { t } = useI18n();
  const [area, setArea] = React.useState<CaptureArea | null>(null);
  const [drag, setDrag] = React.useState<Drag | null>(null);
  const surface = React.useRef<HTMLDivElement>(null);
  const selected = area && area.width > 0 && area.height > 0 ? area : null;

  React.useEffect(() => {
    // A layout change invalidates the pixels the user agreed to include.
    window.addEventListener("resize", onCancel);
    return () => window.removeEventListener("resize", onCancel);
  }, [onCancel]);

  function start(event: React.PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || drag || saving) return;
    event.preventDefault();
    surface.current?.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture?.(event.pointerId);
    const mode = (event.target as HTMLElement).closest<HTMLElement>("[data-handle]")?.dataset.handle as Drag["mode"] | undefined;
    setDrag({ id: event.pointerId, start: point(event), mode: mode ?? "draw", area });
    if (!mode) setArea(null);
  }

  function update(event: React.PointerEvent, finish: boolean) {
    if (!drag || drag.id !== event.pointerId) return;
    const next = dragArea(drag, point(event));
    setArea(next.width && next.height ? next : null);
    if (finish) setDrag(null);
  }

  function cancelDrag(event: React.PointerEvent) {
    if (drag?.id !== event.pointerId) return;
    setArea(drag.area);
    setDrag(null);
  }

  function selectAll() {
    setArea({ x: 0, y: 0, width: window.innerWidth, height: window.innerHeight });
    surface.current?.focus({ preventScroll: true });
  }

  function keyDown(event: React.KeyboardEvent) {
    // Canvas editors listen on document for Enter, Tab and Delete.
    event.stopPropagation();
    if (saving || drag) return;
    if (event.key === "a" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      selectAll();
    } else if (selected && event.key === "Enter" && event.target === surface.current) {
      event.preventDefault();
      onConfirm(selected);
    } else if (selected && event.key.startsWith("Arrow")) {
      event.preventDefault();
      const step = event.shiftKey ? 10 : 1;
      setArea(moveArea(selected, event.key === "ArrowRight" ? step : event.key === "ArrowLeft" ? -step : 0,
        event.key === "ArrowDown" ? step : event.key === "ArrowUp" ? -step : 0));
    }
  }

  // Keep the toolbar next to the selection, flipping it above or inside at the viewport edge.
  const bottom = selected ? selected.y + selected.height : 0;
  const toolbarTop = bottom + 60 <= window.innerHeight ? bottom + 12
    : selected && selected.y >= 60 ? selected.y - 56 : window.innerHeight - 56;

  return (
    <Dialog.Root open onOpenChange={open => { if (!open) onCancel(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50" data-html2canvas-ignore />
        <Dialog.Content
          ref={surface}
          data-testid="feedback-screenshot-overlay"
          data-html2canvas-ignore
          aria-busy={saving}
          className="fixed inset-0 z-50 touch-none select-none overflow-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          onOpenAutoFocus={event => { event.preventDefault(); surface.current?.focus({ preventScroll: true }); }}
          onCloseAutoFocus={event => { event.preventDefault(); onRestoreFocus(); }}
          onEscapeKeyDown={event => event.stopPropagation()}
          onKeyDown={keyDown}
          onContextMenu={event => { event.preventDefault(); onCancel(); }}
        >
          <Dialog.Title className="sr-only">{t("feedbackOverlay.capture.title")}</Dialog.Title>
          <Dialog.Description className="sr-only">{t("feedbackOverlay.capture.hint")}</Dialog.Description>
          <div
            data-testid="feedback-screenshot-area"
            className={cn("absolute inset-0 cursor-crosshair", !selected && "bg-inverse/40")}
            onPointerDown={start}
            onPointerMove={event => update(event, false)}
            onPointerUp={event => update(event, true)}
            onPointerCancel={cancelDrag}
            onLostPointerCapture={cancelDrag}
            onDoubleClick={() => { if (selected && !saving) onConfirm(selected); }}
          >
            {selected && (
              <div
                data-testid="feedback-screenshot-selection"
                data-handle="move"
                className="absolute cursor-move ring-2 ring-ai outline outline-[100vmax] outline-inverse/50"
                style={{ left: selected.x, top: selected.y, width: selected.width, height: selected.height }}
              >
                {(Object.keys(handles) as Handle[]).map(handle => (
                  <span
                    key={handle}
                    data-handle={handle}
                    data-testid={`feedback-screenshot-handle-${handle}`}
                    className={cn("absolute grid size-6 -translate-x-1/2 -translate-y-1/2 place-items-center", handles[handle])}
                  >
                    <span className="size-2.5 rounded-full border border-card bg-ai shadow-sm" />
                  </span>
                ))}
              </div>
            )}
            {selected && (
              <span className="pointer-events-none absolute rounded-sm bg-inverse px-1.5 py-0.5 font-mono text-11 text-inverse-foreground"
                style={{ left: clamp(selected.x, window.innerWidth - 100), top: selected.y >= 30 ? selected.y - 30 : selected.y + 10 }}>
                {selected.width} × {selected.height}
              </span>
            )}
          </div>
          {!drag && (
            <div
              className={cn("pointer-events-none absolute flex min-w-min items-center px-2", selected ? "justify-end" : "inset-x-0 top-4 justify-center")}
              style={selected ? { top: toolbarTop, width: Math.min(window.innerWidth, selected.x + selected.width + 8) } : undefined}
            >
              <div className="flex items-center gap-1 rounded-lg border border-border bg-card p-1 text-card-foreground shadow-lg [&_button]:pointer-events-auto">
                {!selected && <span className="px-2 text-12">{t("feedbackOverlay.capture.hint")}</span>}
                <Button variant="ghost" size="icon" type="button" onClick={selectAll} disabled={saving}
                  title={t("feedbackOverlay.capture.full")} aria-label={t("feedbackOverlay.capture.full")} data-testid="feedback-screenshot-full">
                  <Maximize aria-hidden className="size-4" />
                </Button>
                {selected && (
                  <Button variant="ghost" size="icon" type="button" onClick={() => setArea(null)} disabled={saving}
                    title={t("feedbackOverlay.capture.reset")} aria-label={t("feedbackOverlay.capture.reset")} data-testid="feedback-screenshot-reset">
                    <RotateCcw aria-hidden className="size-4" />
                  </Button>
                )}
                <Button variant="ghost" size="icon" type="button" onClick={onCancel}
                  title={t("feedbackOverlay.cancel")} aria-label={t("feedbackOverlay.cancel")} data-testid="feedback-screenshot-cancel">
                  <X aria-hidden className="size-4" />
                </Button>
                {selected && (
                  <Button variant="primary" size="sm" type="button" onClick={() => onConfirm(selected)} disabled={saving}
                    data-testid="feedback-screenshot-confirm">
                    {saving ? <Loader2 aria-hidden className="size-4 animate-spin" /> : <Check aria-hidden className="size-4" />}
                    {t("feedbackOverlay.capture.add")}
                  </Button>
                )}
              </div>
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
