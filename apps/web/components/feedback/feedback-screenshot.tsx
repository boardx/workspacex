"use client";
import * as React from "react";
import { Scissors } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { useI18n } from "@/lib/i18n/provider";
import { FeedbackSnippingOverlay } from "./feedback-snipping-overlay";

export function useFeedbackScreenshot(addAttachments: (files: File[]) => void, disabled: boolean) {
  const { t } = useI18n();
  const [hideWindow, setHideWindow] = React.useState(true);
  const [active, setActive] = React.useState(false);
  const [failed, setFailed] = React.useState(false);
  const trigger = React.useRef<HTMLButtonElement>(null);
  const cancel = React.useCallback(() => setActive(false), []);
  const fail = React.useCallback(() => { setFailed(true); setActive(false); }, []);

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
      <FeedbackSnippingOverlay onCancel={cancel} onError={fail}
        onAttach={file => { addAttachments([file]); cancel(); }}
        onRestoreFocus={() => trigger.current?.focus({ preventScroll: true })} />
    ),
  };
}
