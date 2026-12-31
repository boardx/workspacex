"use client";
import * as React from "react";
import { Scissors } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { useI18n } from "@/lib/i18n/provider";
import { captureFeedback, type CaptureArea } from "./capture-feedback";
import { FeedbackSnippingOverlay } from "./feedback-snipping-overlay";

export function useFeedbackScreenshot(addAttachments: (files: File[]) => void, disabled: boolean) {
  const { t } = useI18n();
  const [hideWindow, setHideWindow] = React.useState(true);
  const [active, setActive] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [failed, setFailed] = React.useState(false);
  const request = React.useRef<AbortController | null>(null);
  const trigger = React.useRef<HTMLButtonElement>(null);

  React.useEffect(() => () => request.current?.abort(), []);

  const cancel = React.useCallback(() => {
    request.current?.abort();
    request.current = null;
    setSaving(false);
    setActive(false);
  }, []);

  async function confirm(area: CaptureArea) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setSaving(true);
    try {
      const file = await captureFeedback(area, controller.signal);
      if (!controller.signal.aborted) addAttachments([file]);
    } catch {
      if (!controller.signal.aborted) setFailed(true);
    } finally {
      if (!controller.signal.aborted) cancel();
    }
  }

  return {
    active,
    hideDialog: active && hideWindow,
    cancel,
    controls: (
      <>
        <Button ref={trigger} type="button" size="sm" variant="outline" disabled={disabled} data-testid="feedback-screenshot"
          onClick={() => { setFailed(false); setActive(true); }}>
          <Scissors aria-hidden className="h-3.5 w-3.5" />
          {t("feedbackOverlay.capture")}
        </Button>
        <Checkbox checked={hideWindow} onChange={event => setHideWindow(event.target.checked)}
          disabled={disabled} data-testid="feedback-screenshot-hide"
          label={<span className="text-12">{t("feedbackOverlay.capture.hide")}</span>} />
        {failed && (
          <p role="alert" className="basis-full text-12 text-destructive">{t("feedbackOverlay.capture.failed")}</p>
        )}
      </>
    ),
    overlay: active && (
      <FeedbackSnippingOverlay onCancel={cancel} onConfirm={confirm} saving={saving}
        onRestoreFocus={() => trigger.current?.focus({ preventScroll: true })} />
    ),
  };
}
