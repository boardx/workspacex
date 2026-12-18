"use client";
import * as React from "react";
import { useI18n } from "@/lib/i18n/provider";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

export const narrowDesigner = "(max-width: 1023px)";

/** Render one editor instance: inline on desktop, focus-trapped on demand on narrow screens. */
export function ResponsiveDesignerPanel({ title, enabled, disabled, children, onCloseAutoFocus }: {
  title: string; enabled: boolean; disabled?: boolean; children: React.ReactNode;
  onCloseAutoFocus?: (event: Event) => void;
}) {
  const { t } = useI18n();
  const [narrow, setNarrow] = React.useState(false);
  const [open, setOpen] = React.useState(false);
  React.useEffect(() => {
    if (!enabled || !window.matchMedia) return;
    const media = window.matchMedia(narrowDesigner);
    const update = () => { setNarrow(media.matches); if (!media.matches) setOpen(false); };
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [enabled]);
  if (!enabled || !narrow) return <>{children}</>;
  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogTrigger asChild><Button type="button" variant="outline" className="h-auto min-w-0 whitespace-normal px-2 py-2" disabled={disabled} aria-expanded={open}>{t("survey.design.openPanel", { title })}</Button></DialogTrigger>
    <DialogContent data-survey-panel className="w-[calc(100%-2rem)] max-w-xl overflow-y-auto" onCloseAutoFocus={onCloseAutoFocus}>
      <DialogTitle>{title}</DialogTitle>
      <DialogDescription>{t("survey.design.panelHint")}</DialogDescription>
      <fieldset disabled={disabled} className="min-w-0">{children}</fieldset>
    </DialogContent>
  </Dialog>;
}
