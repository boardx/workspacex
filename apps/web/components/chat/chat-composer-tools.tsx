"use client";

import { Plus } from "lucide-react";
import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { useI18n } from "@/lib/i18n/provider";
import { ComposerIconButton } from "./chat-composer-icon-button";
import { useChatPopoverSlot } from "./chat-popover-coordinator";

/** Visible, enabled controls only. Search retains its editing keys. */
export function navigateComposerOptions(event: KeyboardEvent<HTMLElement>, selector = "button:enabled") {
  if (event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const { key, currentTarget, target } = event;
  if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(key) || !currentTarget.contains(target as Node)) return;
  if (target instanceof HTMLInputElement && (key === "Home" || key === "End")) return;
  const options = Array.from(currentTarget.querySelectorAll<HTMLElement>(selector)).filter((el) => el.getClientRects().length > 0);
  if (!options.length) return;
  const index = options.findIndex((option) => option === target);
  const next = key === "Home" ? 0 : key === "End" ? options.length - 1
    : key === "ArrowDown" ? (index + 1) % options.length : index <= 0 ? options.length - 1 : index - 1;
  event.preventDefault();
  event.stopPropagation();
  options[next]?.focus();
}

/** 工具入口和二级选择器共用互斥槽。收起时保留子树，让决策弹窗继续持有草稿。 */
export function ChatComposerTools({
  triggerRef, attachmentCount, attachmentOpen, disabled, children,
}: {
  triggerRef: RefObject<HTMLButtonElement>;
  attachmentCount: number;
  attachmentOpen: boolean;
  disabled: boolean;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useChatPopoverSlot("chat-composer-tools");
  const root = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const id = useId();
  const wasPickingFiles = useRef(false);
  useEffect(() => {
    if (wasPickingFiles.current && !attachmentOpen) triggerRef.current?.focus();
    wasPickingFiles.current = attachmentOpen;
  }, [attachmentOpen, triggerRef]);
  useEffect(() => {
    if (!open) return;
    const dismissOutside = (event: Event) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", dismissOutside);
    document.addEventListener("focusin", dismissOutside);
    panel.current?.querySelector<HTMLButtonElement>("button:enabled")?.focus();
    return () => {
      document.removeEventListener("pointerdown", dismissOutside);
      document.removeEventListener("focusin", dismissOutside);
    };
  }, [open, setOpen]);

  function close() {
    setOpen(false);
    triggerRef.current?.focus();
  }

  return (
    <div
      ref={root}
      className="shrink-0"
      onKeyDown={(event) => {
        if (open && event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          close();
        }
      }}
    >
      <ComposerIconButton
        ref={triggerRef}
        subtle
        data-testid="chat-composer-tools"
        label={t("chatComposer.tools")}
        aria-controls={id}
        aria-expanded={open}
        aria-haspopup="dialog"
        disabled={disabled}
        badge={attachmentCount}
        badgeTestId="chat-attachment-count"
        onClick={() => setOpen((value) => !value)}
      >
        <Plus aria-hidden className="h-5 w-5" />
      </ComposerIconButton>
      <div
        role="dialog"
        aria-label={t("chatComposer.tools")}
        id={id}
        ref={panel}
        hidden={!open}
        onKeyDown={(event) => navigateComposerOptions(event)}
        className="absolute bottom-full left-0 z-30 mb-3 max-h-[45dvh] w-56 max-w-[90cqw] overflow-y-auto rounded-2xl border border-border bg-popover p-1.5 shadow-lg"
        onClickCapture={(event) => {
          // 决策弹窗通过 portal 渲染。只有工具面板自身的按钮才交还焦点。
          const button = (event.target as Element).closest("button:enabled");
          if (button && event.currentTarget.contains(button)) close();
        }}
      >
        {children}
        <p className="mt-1 hidden border-t border-border-subtle px-2.5 py-2 text-11 text-muted-foreground sm:block">
          {t("chatComposer.shortcuts")}
        </p>
      </div>
    </div>
  );
}
