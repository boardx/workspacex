"use client";
import * as React from "react";
import { Check, Loader2, Scissors } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useI18n } from "@/lib/i18n/provider";
import { captureFeedback, screenshotFile, type CaptureArea } from "./capture-feedback";

export function useFeedbackScreenshot(addAttachments: (files: File[]) => void, disabled: boolean) {
  const { t } = useI18n();
  const [hideWindow, setHideWindow] = React.useState(true);
  const [capturing, setCapturing] = React.useState(false);
  const [frame, setFrame] = React.useState<HTMLCanvasElement | null>(null);
  const [notice, setNotice] = React.useState<"cancelled" | "failed" | null>(null);
  const request = React.useRef<AbortController | null>(null);
  const button = React.useRef<HTMLButtonElement>(null);

  React.useEffect(() => () => request.current?.abort(), []);

  const cancel = React.useCallback(() => {
    request.current?.abort();
    request.current = null;
    setCapturing(false);
    setFrame(null);
    requestAnimationFrame(() => button.current?.focus({ preventScroll: true }));
  }, []);

  async function capture() {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setNotice(null);
    setCapturing(true);
    try {
      // Invoke the picker in this click's user activation. The backdrop stays mounted throughout.
      const snapshot = await captureFeedback(controller.signal);
      if (!controller.signal.aborted) setFrame(snapshot);
    } catch (error) {
      if (controller.signal.aborted) return;
      const cancelled = error instanceof DOMException && ["NotAllowedError", "AbortError"].includes(error.name);
      setNotice(cancelled ? "cancelled" : "failed");
      cancel();
    } finally {
      if (!controller.signal.aborted) setCapturing(false);
    }
  }

  async function confirm(area: CaptureArea | null) {
    const controller = request.current;
    if (!frame || !controller) return;
    try {
      const file = await screenshotFile(frame, area);
      if (!controller.signal.aborted) addAttachments([file]);
    } catch {
      if (!controller.signal.aborted) setNotice("failed");
    } finally {
      if (!controller.signal.aborted) cancel();
    }
  }

  return {
    active: capturing || frame !== null,
    hideDialog: capturing && hideWindow,
    cancel,
    controls: (
      <>
        <Button type="button" size="sm" variant="outline" ref={button} disabled={disabled || capturing}
          data-testid="feedback-screenshot" onClick={() => void capture()}>
          {capturing ? <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" /> : <Scissors aria-hidden className="h-3.5 w-3.5" />}
          {t("feedbackOverlay.capture")}
        </Button>
        <Checkbox checked={hideWindow} onChange={event => setHideWindow(event.target.checked)}
          disabled={disabled || capturing} data-testid="feedback-screenshot-hide"
          label={<span className="text-12">{t("feedbackOverlay.capture.hide")}</span>} />
        {notice && (
          <p role="status" className="basis-full text-12 text-muted-foreground">
            {t(notice === "failed" ? "feedbackOverlay.capture.failed" : "feedbackOverlay.capture.cancelled")}
          </p>
        )}
      </>
    ),
    preview: frame && <ScreenshotPreview frame={frame} onCancel={cancel} onConfirm={confirm} />,
  };
}

function ScreenshotPreview({ frame, onCancel, onConfirm }: {
  frame: HTMLCanvasElement;
  onCancel: () => void;
  onConfirm: (area: CaptureArea | null) => Promise<void>;
}) {
  const { t } = useI18n();
  const start = React.useRef<{ x: number; y: number; id: number } | null>(null);
  const [area, setArea] = React.useState<CaptureArea | null>(null);
  const [saving, setSaving] = React.useState(false);
  const mountFrame = React.useCallback((node: HTMLDivElement | null) => {
    if (node) {
      frame.className = "block h-auto w-full";
      node.replaceChildren(frame);
    }
  }, [frame]);

  function point(event: React.PointerEvent<HTMLDivElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width)),
      y: Math.max(0, Math.min(1, (event.clientY - bounds.top) / bounds.height)),
    };
  }
  function select(event: React.PointerEvent<HTMLDivElement>) {
    const anchor = start.current;
    if (!anchor || anchor.id !== event.pointerId) return;
    const end = point(event);
    setArea({
      x: Math.min(anchor.x, end.x), y: Math.min(anchor.y, end.y),
      width: Math.abs(anchor.x - end.x), height: Math.abs(anchor.y - end.y),
    });
  }

  return (
    <Dialog open onOpenChange={open => { if (!open) onCancel(); }}>
      <DialogContent hideClose className="h-dvh max-h-none w-full max-w-none items-center justify-center gap-3 rounded-none border-0 bg-background p-3" data-testid="feedback-screenshot-preview">
        <DialogTitle>{t("feedbackOverlay.capture.title")}</DialogTitle>
        <DialogDescription className="text-center">{t("feedbackOverlay.capture.hint")}</DialogDescription>
        <div
          className="relative min-h-0 cursor-crosshair touch-none select-none overflow-hidden rounded-md border border-border"
          style={{ width: `min(100%, calc((100dvh - 11rem) * ${frame.width / frame.height}))` }}
          data-testid="feedback-screenshot-area"
          onPointerDown={event => {
            if (event.button !== 0 || start.current || saving) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            start.current = { ...point(event), id: event.pointerId };
            select(event);
          }}
          onPointerMove={select}
          onPointerUp={event => {
            if (start.current?.id !== event.pointerId) return;
            select(event);
            start.current = null;
          }}
          onLostPointerCapture={() => { start.current = null; }}
        >
          <div ref={mountFrame} />
          {area && (
            <div className="pointer-events-none absolute border-2 border-primary outline outline-[100vmax] outline-inverse/50"
              style={{ left: `${area.x * 100}%`, top: `${area.y * 100}%`, width: `${area.width * 100}%`, height: `${area.height * 100}%` }} />
          )}
        </div>
        <div className="flex flex-wrap justify-center gap-2">
          <Button type="button" size="sm" variant="ghost" onClick={onCancel} data-testid="feedback-screenshot-cancel">
            {t("feedbackOverlay.cancel")}
          </Button>
          {area && <Button type="button" size="sm" variant="outline" disabled={saving} onClick={() => setArea(null)}>
            {t("feedbackOverlay.capture.reset")}
          </Button>}
          <Button type="button" size="sm" variant="primary" data-testid="feedback-screenshot-confirm"
            disabled={saving || (area !== null && (area.width * frame.width < 1 || area.height * frame.height < 1))}
            onClick={() => { setSaving(true); void onConfirm(area); }}>
            <Check aria-hidden className="h-4 w-4" />
            {t("feedbackOverlay.capture.add")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
