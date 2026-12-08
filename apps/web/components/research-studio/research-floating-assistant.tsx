"use client";
import { useI18n } from "@/lib/i18n/provider";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { Bot, X } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Research-only launcher: intake and saved sessions share the same visual placement. */
export function ResearchFloatingAssistant({ children, open, onOpenChange }: {
  children: ReactNode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useI18n();
  const panelId = useId();
  const launcher = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (open) closeButton.current?.focus(); }, [open]);
  const close = () => { onOpenChange(false); launcher.current?.focus(); };
  return <div className="fixed bottom-4 right-4 z-30 max-w-[calc(100vw-2rem)] md:bottom-5 md:left-10 md:right-auto">
    <Button ref={launcher} aria-controls={open ? panelId : undefined} variant="primary" className="h-10 rounded-full px-5 text-base shadow-lg" aria-expanded={open} onClick={() => onOpenChange(!open)}><Bot className="mr-2 size-5" aria-hidden />{t("research.assistant.launcher")}</Button>
    {open && <aside id={panelId} aria-label={t("research.assistant.name")} onKeyDown={(event) => { if (event.key === "Escape" && !event.nativeEvent.isComposing && event.keyCode !== 229) { event.stopPropagation(); close(); } }} className="absolute bottom-14 right-0 flex flex-col max-h-[70dvh] w-[min(24rem,calc(100vw-2rem))] overflow-hidden rounded-xl border border-border bg-card p-4 shadow-xl md:left-0 md:right-auto [@media(max-height:28rem)]:fixed [@media(max-height:28rem)]:inset-y-2 [@media(max-height:28rem)]:right-4 [@media(max-height:28rem)]:max-h-none" data-testid="guided-research-six-step-assistant"><div className="mb-3 flex shrink-0 items-center justify-between gap-3 border-b border-border pb-2"><h2 className="text-base font-semibold">{t("research.assistant.name")}</h2><Button ref={closeButton} variant="ghost" size="icon" aria-label={t("research.assistant.close")} onClick={close}><X className="size-4" aria-hidden /></Button></div><div className="min-h-0 overflow-y-auto">{children}</div></aside>}
  </div>;
}
