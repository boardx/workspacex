"use client";

import * as React from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Start, type StartProps } from "./studio/start";

export function DigitalInterviewCreateModal({
  open,
  onOpenChange,
  ...props
}: Omit<StartProps, "identity" | "started" | "back" | "onBusy" | "escapeRef"> & {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [busy, setBusy] = React.useState(false);
  const escape = React.useRef<() => void>(null);
  const focus = React.useRef<HTMLElement | null>(null);
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(value) => {
        if (!busy) onOpenChange(value);
      }}
    >
      <Dialog.Portal>
        <Dialog.Content
          data-testid="itv-create-dialog"
          className="fixed inset-0 z-50 overflow-auto bg-card"
          aria-describedby={undefined}
          onEscapeKeyDown={(e) => {
            e.preventDefault();
            if (e.isComposing) return;
            escape.current?.();
          }}
          onOpenAutoFocus={(e) => {
            focus.current = document.activeElement as HTMLElement;
            e.preventDefault();
            document.getElementById("itv-topic")?.focus();
          }}
          onCloseAutoFocus={(e) => {
            if (focus.current?.isConnected) {
              e.preventDefault();
              focus.current.focus();
            }
          }}
        >
          <Start {...props} escapeRef={escape} back={() => onOpenChange(false)} onBusy={setBusy} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
