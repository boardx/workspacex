"use client";

import * as React from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { FrozenPage, MarkPreview, SnipLens } from "./snip-canvas";
import { brushWidth, eraseAt, textSize, textLineHeight, type Mark, type Point } from "./snip-marks";
import { createTargetPicker } from "./snip-targets";
import { inks, SnipToolbar, tools, type Output, type Tool } from "./snip-toolbar";
import { useSnipFrame } from "./use-snip-frame";
import styles from "./snip.module.css";
import { useI18n } from "@/lib/i18n/provider";
import { cn } from "@/lib/utils";
import { pixelBounds, type CaptureArea } from "./capture-feedback";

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

type Stroke = { id: number; mark: Mark };
type TextDraft = Point & { value: string };

function useMarkHistory() {
  const [history, setHistory] = React.useState<Mark[][]>([[]]);
  const [index, setIndex] = React.useState(0);
  const marks = history[index]!;
  function commit(next: Mark[]) {
    const steps = history.slice(0, index + 1);
    setHistory([...steps, next]);
    setIndex(steps.length);
  }
  return {
    marks, commit, canUndo: index > 0, canRedo: index + 1 < history.length,
    undo: () => setIndex(i => Math.max(0, i - 1)),
    redo: () => setIndex(i => Math.min(i + 1, history.length - 1)),
    clear: () => { setHistory([[]]); setIndex(0); },
  };
}

export function FeedbackSnippingOverlay({ onCancel, onAttach, onError, onRestoreFocus }: {
  onCancel: () => void;
  onAttach: (file: File) => void;
  onError: () => void;
  onRestoreFocus: () => void;
}) {
  const { t } = useI18n();
  const { frame, output, notice, saving } = useSnipFrame(onAttach, onError);
  const [area, setArea] = React.useState<CaptureArea | null>(null);
  const [hover, setHover] = React.useState<CaptureArea | null>(null);
  const [lens, setLens] = React.useState<Point | null>(null);
  const [drag, setDrag] = React.useState<Drag | null>(null);
  const [stroke, setStroke] = React.useState<Stroke | null>(null);
  const [draft, setDraft] = React.useState<TextDraft | null>(null);
  const [tool, setTool] = React.useState<Tool | null>(null);
  const [size, setSize] = React.useState(2);
  const [ink, setInk] = React.useState(inks[0]!);
  const [highlight, setHighlight] = React.useState(inks[2]!);
  const color = tool === "highlight" ? highlight : ink;
  const brush = React.useRef<HTMLSpanElement>(null);
  const diameter = tool === "eraser" ? 12 : tool === "mosaic" || tool === "highlight" ? brushWidth(tool, size) : 0;
  const surface = React.useRef<HTMLDivElement>(null);
  const preview = React.useRef<HTMLCanvasElement>(null);
  const picker = React.useRef<ReturnType<typeof createTargetPicker> | null>(null);
  const history = useMarkHistory();
  const selected = area ?? hover;
  const dimensions = selected && pixelBounds(selected, frame?.scale ?? 1);
  const busy = !!drag || !!stroke;
  const marks = stroke ? [...history.marks, stroke.mark] : history.marks;
  const focus = () => surface.current?.focus({ preventScroll: true });

  React.useLayoutEffect(() => {
    picker.current = createTargetPicker();
    // A new viewport invalidates both our pixel coordinates and the visible content.
    window.addEventListener("resize", onCancel);
    return () => window.removeEventListener("resize", onCancel);
  }, [onCancel]);

  function finishText() {
    if (!draft) return history.marks;
    setDraft(null);
    if (!draft.value.trim()) return history.marks;
    const text: Mark = { tool: "text", size, color, points: [{ x: draft.x, y: draft.y }], text: draft.value };
    const next = [...history.marks, text];
    history.commit(next);
    return next;
  }

  function choose(next: Tool) {
    finishText();
    setTool(tool === next ? null : next);
    focus();
  }

  function reset() {
    setDraft(null);
    setTool(null);
    setArea(null);
    setHover(null);
    setLens(null);
    history.clear();
    focus();
  }

  function selectAll() {
    finishText();
    setArea({ x: 0, y: 0, width: window.innerWidth, height: window.innerHeight });
    setHover(null);
    setLens(null);
    focus();
  }

  function send(action: Output) {
    if (!area || !frame || saving || busy) return;
    void output(action, area, finishText(), draft ? null : preview.current);
    focus();
  }

  function start(event: React.PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || busy || saving) return;
    event.preventDefault();
    if (draft) {
      finishText();
      focus();
      return;
    }
    focus();
    const start = point(event);
    const mode = (event.target as HTMLElement).closest<HTMLElement>("[data-handle]")?.dataset.handle as Drag["mode"] | undefined;
    const id = event.pointerId;
    setHover(null);
    setLens(null);
    if (tool && area && mode === "move") {
      if (tool === "text") {
        const height = textLineHeight(size);
        setDraft({
          x: Math.max(area.x, Math.min(start.x, area.x + area.width - textSize(size))),
          y: Math.max(area.y, Math.min(start.y, area.y + area.height - height)), value: "",
        });
      } else if (tool === "eraser") {
        const next = eraseAt(history.marks, start);
        if (next.length < history.marks.length) history.commit(next);
      } else {
        event.currentTarget.setPointerCapture?.(id);
        setStroke({ id, mark: { tool, points: [start], size, color } });
      }
      return;
    }
    event.currentTarget.setPointerCapture?.(id);
    setDrag({ id, start, mode: mode ?? "draw", area });
    if (!mode) setArea(null);
  }

  function update(event: React.PointerEvent, finish: boolean) {
    const here = point(event);
    if (brush.current && area) {
      const inside = here.x >= area.x && here.x < area.x + area.width && here.y >= area.y && here.y < area.y + area.height;
      brush.current.hidden = !inside || !!drag || event.pointerType === "touch";
      brush.current.style.left = here.x + "px";
      brush.current.style.top = here.y + "px";
    }
    if (stroke && stroke.id === event.pointerId) {
      const mark = stroke.mark;
      const first = mark.points[0]!;
      const free = mark.tool === "pen" || mark.tool === "highlight" || mark.tool === "mosaic";
      const next = { ...mark, points: free ? [...mark.points, here] : [first, here] };
      if (finish) {
        if (free || first.x !== here.x || first.y !== here.y) history.commit([...history.marks, next]);
        setStroke(null);
      } else setStroke({ id: stroke.id, mark: next });
      return;
    }
    if (saving || stroke || (drag && drag.id !== event.pointerId)) return;
    if (!drag) {
      if (!area && !finish && event.pointerType !== "touch") {
        setHover(picker.current?.(here.x, here.y) ?? null);
        setLens(here);
      }
      return;
    }
    const next = dragArea(drag, here);
    const single = drag.mode === "draw" && next.width < 3 && next.height < 3;
    if (finish && single) {
      setArea(picker.current?.(drag.start.x, drag.start.y) ?? drag.area);
    } else {
      setArea(next.width && next.height ? next : finish ? drag.area : null);
    }
    if (finish) setDrag(null);
    setLens(finish || drag.mode === "move" || event.pointerType === "touch" ? null : here);
  }

  function cancelDrag(event: React.PointerEvent) {
    if (stroke && stroke.id === event.pointerId) setStroke(null);
    if (!drag || drag.id !== event.pointerId) return;
    setArea(drag.area);
    setDrag(null);
    setLens(null);
  }

  function keyDown(event: React.KeyboardEvent) {
    // Canvas editors listen on document for Enter, Tab and Delete.
    event.stopPropagation();
    if (saving || busy || event.nativeEvent.isComposing) return;
    if (draft) {
      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        finishText();
        focus();
      }
      return;
    }
    const key = event.key.toLowerCase();
    if (event.metaKey || event.ctrlKey) {
      if (key === "a") selectAll();
      else if (area && key === "z") event.shiftKey ? history.redo() : history.undo();
      else if (area && key === "y") history.redo();
      else if (area && key === "c") send("copy");
      else if (area && key === "s") send("save");
      else return;
      event.preventDefault();
    } else if (area && event.key === "Enter" && event.target === surface.current) {
      event.preventDefault();
      send("confirm");
    } else if (area && event.key.startsWith("Arrow")) {
      event.preventDefault();
      const step = event.shiftKey ? 10 : 1;
      setArea(moveArea(area, event.key === "ArrowRight" ? step : event.key === "ArrowLeft" ? -step : 0,
        event.key === "ArrowDown" ? step : event.key === "ArrowUp" ? -step : 0));
    } else if (area && !event.altKey) {
      const match = tools.find(([, , hotkey]) => hotkey.toLowerCase() === key);
      if (match) { event.preventDefault(); choose(match[0]); }
    }
  }

  function back() {
    if (stroke) setStroke(null);
    else if (drag) { setArea(drag.area); setDrag(null); setLens(null); }
    else if (draft) { setDraft(null); focus(); }
    else if (tool) { setTool(null); focus(); }
    else onCancel();
  }

  const label = notice ? t(`feedbackOverlay.capture.${notice}`) : !frame ? t("feedbackOverlay.capture.preparing") : null;
  return (
    <Dialog.Root open onOpenChange={open => { if (!open) onCancel(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50" data-html2canvas-ignore />
        <Dialog.Content
          ref={surface}
          data-testid="feedback-screenshot-overlay"
          data-html2canvas-ignore
          aria-busy={!frame || !!saving}
          className={cn(styles.surface, "fixed inset-0 z-50 touch-none select-none overflow-hidden")}
          onOpenAutoFocus={event => { event.preventDefault(); focus(); }}
          onCloseAutoFocus={event => { event.preventDefault(); onRestoreFocus(); }}
          onEscapeKeyDown={event => { event.stopPropagation(); event.preventDefault(); if (!event.isComposing) back(); }}
          onKeyDown={keyDown}
          onContextMenu={event => { event.preventDefault(); back(); }}
        >
          <Dialog.Title className="sr-only">{t("feedbackOverlay.capture.title")}</Dialog.Title>
          <Dialog.Description className="sr-only">{t("feedbackOverlay.capture.hint")}</Dialog.Description>
          {frame && <FrozenPage frame={frame} />}
          <div
            data-testid="feedback-screenshot-area"
            className={cn("absolute inset-0 cursor-crosshair", !selected && styles.empty)}
            onPointerDown={start}
            onPointerMove={event => update(event, false)}
            onPointerUp={event => update(event, true)}
            onPointerCancel={cancelDrag}
            onLostPointerCapture={cancelDrag}
            onPointerLeave={() => { setHover(null); setLens(null); if (brush.current) brush.current.hidden = true; }}
            onDoubleClick={() => { if (!tool) send("confirm"); }}
          >
            {selected && (
              <div
                data-testid={area ? "feedback-screenshot-selection" : "feedback-screenshot-target"}
                data-handle={area ? "move" : undefined}
                className={cn(styles.box, !area ? "pointer-events-none" : !tool ? "cursor-move" :
                  tool === "text" ? "cursor-text" : "cursor-crosshair")}
                style={{ left: selected.x, top: selected.y, width: selected.width, height: selected.height }}
              >
                {area && frame && marks.length > 0 && <MarkPreview layer={preview} area={area} frame={frame} marks={marks} />}
                {area && !stroke && (Object.keys(handles) as Handle[]).map(handle => (
                  <span
                    key={handle}
                    data-handle={handle}
                    data-testid={`feedback-screenshot-handle-${handle}`}
                    className={cn("absolute grid size-6 -translate-x-1/2 -translate-y-1/2 place-items-center", handles[handle])}
                  >
                    <span className={styles.handle} />
                  </span>
                ))}
              </div>
            )}
            {selected && dimensions && (
              <span className={styles.badge} style={{
                left: clamp(selected.x, window.innerWidth - 114),
                top: selected.y >= 30 ? selected.y - 30 : selected.y + 10,
              }}>
                {dimensions.width} × {dimensions.height}
              </span>
            )}
          </div>
          {area && diameter > 0 && (
            <span ref={brush} hidden aria-hidden className={styles.brush} style={{ width: diameter, height: diameter }} />
          )}
          {draft && area && (
            <textarea
              autoFocus
              aria-label={t("feedbackOverlay.capture.writing")}
              data-testid="feedback-screenshot-writing"
              className={styles.writing}
              value={draft.value}
              rows={draft.value.split("\n").length}
              wrap="off"
              onChange={event => setDraft({ ...draft, value: event.target.value })}
              style={{ left: draft.x, top: draft.y, width: area.x + area.width - draft.x,
                maxHeight: area.y + area.height - draft.y, color, fontSize: textSize(size), lineHeight: textLineHeight(size) + "px" }}
            />
          )}
          {!busy && (
            <SnipToolbar area={area} tool={tool} color={color} size={size} saving={saving} ready={!!frame}
              canUndo={history.canUndo || !!draft} canRedo={history.canRedo && !draft}
              onUndo={() => { if (draft) setDraft(null); else history.undo(); focus(); }}
              onRedo={() => { history.redo(); focus(); }}
              onTool={choose} onColor={tool === "highlight" ? setHighlight : setInk} onSize={setSize} onCancel={onCancel}
              onFull={selectAll} onReset={reset} onExport={send} />
          )}
          {lens && frame && <SnipLens frame={frame} point={lens} />}
          {label && <span role="status" className={cn(styles.badge, "bottom-4 left-1/2 -translate-x-1/2")}>{label}</span>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
