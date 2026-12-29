"use client";

import * as React from "react";
import { Ellipsis, RefreshCw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useI18n } from "@/lib/i18n/provider";

export function OverviewHint({ children, label }: { children: React.ReactElement; label: string }) {
  return <TooltipProvider delayDuration={350}>
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side="bottom">{label}</TooltipContent>
    </Tooltip>
  </TooltipProvider>;
}

export function OverviewMenu({ busy, onRefresh }: { busy: boolean; onRefresh: () => void }) {
  const { t } = useI18n();
  const label = t("chatInspector.overview.more");
  return <DropdownMenu>
    <OverviewHint label={label}>
      <DropdownMenuTrigger asChild>
        <Button type="button" data-testid="chat-overview-more" variant="ghost" size="icon" aria-label={label}>
          <Ellipsis aria-hidden className="size-4" />
        </Button>
      </DropdownMenuTrigger>
    </OverviewHint>
    <DropdownMenuContent align="end">
      <DropdownMenuItem data-testid="chat-overview-refresh" disabled={busy} onSelect={onRefresh}>
        <RefreshCw aria-hidden className="size-4" />
        {t("chatInspector.overview.refresh")}
      </DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>;
}

export function SourceMenu({ name, onRemove }: { name: string; onRemove: () => void }) {
  const { t } = useI18n();
  const trigger = React.useRef<HTMLButtonElement>(null);
  const [confirm, setConfirm] = React.useState(false);
  return <>
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" ref={trigger} data-testid="chat-source-more" variant="ghost" size="icon"
          className="size-7 shrink-0" aria-label={t("chatInspector.overview.moreFile", { name })}>
          <Ellipsis aria-hidden className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" onCloseAutoFocus={(event) => {
        if (confirm) event.preventDefault();
      }}>
        <DropdownMenuItem data-testid="chat-source-remove" onSelect={() => setConfirm(true)}
          aria-label={t("chatInspector.overview.removeFile", { name })} className="text-destructive">
          <Trash2 aria-hidden className="size-4" />
          {t("chatInspector.overview.remove")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
    <Dialog open={confirm} onOpenChange={setConfirm}>
      <DialogContent className="max-w-sm" onCloseAutoFocus={(event) => {
        event.preventDefault();
        trigger.current?.focus();
      }}>
        <DialogTitle>{t("chatInspector.overview.remove")}</DialogTitle>
        <DialogDescription className="space-y-2 [overflow-wrap:anywhere]">
          <span className="block font-medium text-foreground">{name}</span>
          <span className="block">{t("chatInspector.overview.removeScope")}</span>
        </DialogDescription>
        <div className="flex justify-end gap-2">
          <DialogClose asChild><Button type="button" variant="outline">{t("chatInspector.overview.cancel")}</Button></DialogClose>
          <Button type="button" variant="destructive" data-testid="chat-source-confirm" onClick={onRemove}>
            {t("chatInspector.overview.remove")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  </>;
}
