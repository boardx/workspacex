"use client";

import { Plus } from "lucide-react";
import { useEffect, useId, useRef, type ReactNode, type RefObject } from "react";
import { useI18n } from "@/lib/i18n/provider";
import { ComposerIconButton } from "./chat-composer-icon-button";
import { useChatPopoverSlot } from "./chat-popover-coordinator";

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
        className="absolute bottom-full left-0 z-30 mb-3 max-h-[45dvh] w-56 max-w-[90cqw] overflow-y-auto rounded-2xl border border-border bg-popover p-1.5 shadow-lg"
        onClickCapture={(event) => {
          // 决策弹窗通过 portal 渲染。只有工具面板自身的按钮才交还焦点。
          const button = (event.target as Element).closest("button:enabled");
          if (button && event.currentTarget.contains(button)) close();
        }}
      >
        {children}
      </div>
    </div>
  );
}
