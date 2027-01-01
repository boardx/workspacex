"use client";

import * as React from "react";
import { MessageSquarePlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/provider";
import { cn } from "@/lib/utils";

const POSITION_KEY = "wsx:feedback-button-position";
const DRAG_THRESHOLD = 5;

type Position = { x: number; y: number };
type Drag = {
  pointerId: number;
  startX: number;
  startY: number;
  left: number;
  top: number;
  width: number;
  height: number;
  movedTo?: Position;
};

function percent(offset: number, available: number) {
  return Math.min(100, Math.max(0, (offset / Math.max(1, available)) * 100));
}

export function FloatingFeedbackButton({ onOpen }: { onOpen: () => void }) {
  const { t } = useI18n();
  const [position, setPosition] = React.useState<Position>();
  const drag = React.useRef<Drag>();
  const dragged = React.useRef(false);

  React.useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(POSITION_KEY) ?? "null");
      if (Number.isFinite(saved?.x) && Number.isFinite(saved?.y)) {
        setPosition({ x: percent(saved.x, 100), y: percent(saved.y, 100) });
      }
    } catch { /* Storage may be unavailable or contain an outdated value. */ }
  }, []);

  function start(event: React.PointerEvent<HTMLButtonElement>) {
    if (event.button !== 0 || drag.current) return;
    const button = event.currentTarget;
    const bounds = button.parentElement!.getBoundingClientRect();
    const rect = button.getBoundingClientRect();
    button.setPointerCapture?.(event.pointerId);
    dragged.current = false;
    drag.current = {
      pointerId: event.pointerId, startX: event.clientX, startY: event.clientY,
      left: rect.left - bounds.left, top: rect.top - bounds.top,
      width: bounds.width - rect.width, height: bounds.height - rect.height,
    };
  }

  function move(event: React.PointerEvent<HTMLButtonElement>) {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    const dx = event.clientX - current.startX;
    const dy = event.clientY - current.startY;
    if (!current.movedTo && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
    current.movedTo = {
      x: percent(current.left + dx, current.width),
      y: percent(current.top + dy, current.height),
    };
    setPosition(current.movedTo);
  }

  function finish(event: React.PointerEvent<HTMLButtonElement>) {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    drag.current = undefined;
    if (!current.movedTo) return;
    dragged.current = true;
    try {
      localStorage.setItem(POSITION_KEY, JSON.stringify(current.movedTo));
    } catch { /* Keep the position in memory when storage is blocked. */ }
  }

  // Percent offsets use the viewport bounds; translate uses the button's own size.
  // Together they preserve the same fraction of available travel after a resize.
  return (
    <div className="pointer-events-none fixed inset-2 z-40 bottom-[max(0.5rem,env(safe-area-inset-bottom))] print:hidden" data-html2canvas-ignore>
      <Button
        type="button"
        variant="outline"
        data-testid="floating-feedback-button"
        title={t("feedbackOverlay.floating")}
        aria-label={t("feedbackOverlay.floating")}
        aria-haspopup="dialog"
        className={cn(
          "pointer-events-auto absolute h-8 touch-none select-none rounded-full border-border bg-card/90 px-2.5 text-11 text-muted-foreground shadow-sm backdrop-blur-md transition-colors duration-fast hover:border-control-outline hover:bg-card hover:text-card-foreground active:cursor-grabbing sm:h-9 sm:px-3 sm:text-12",
          !position && "bottom-16 right-1 md:bottom-3 md:right-3 [body:has(textarea)_&]:bottom-40 md:[body:has(textarea)_&]:bottom-28",
        )}
        style={position && {
          left: `${position.x}%`, top: `${position.y}%`,
          transform: `translate(-${position.x}%, -${position.y}%)`,
        }}
        onPointerDown={start}
        onPointerMove={move}
        onPointerUp={finish}
        onPointerCancel={finish}
        onLostPointerCapture={finish}
        onClick={(event) => {
          if (!dragged.current || event.detail === 0) onOpen();
        }}
      >
        <MessageSquarePlus aria-hidden className="size-4" />
        {t("feedbackOverlay.floatingLabel")}
      </Button>
    </div>
  );
}
