"use client";

import * as React from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Start, type StartProps } from "./studio/start";

export function DigitalInterviewCreateModal({
  open,
  onOpenChange,
  ...props
}: Omit<StartProps, "identity" | "started" | "back" | "onBusy"> & {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [busy, setBusy] = React.useState(false);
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
            const confirmation = document.querySelector<HTMLDialogElement>(
              '[data-testid="screen-start"] dialog[open]',
            );
            if (confirmation) confirmation.close();
            else document.querySelector<HTMLButtonElement>('[data-testid="cancel-start"]')?.click();
          }}
          onOpenAutoFocus={(e) => {
            focus.current = document.activeElement as HTMLElement;
            e.preventDefault();
            const input = document.getElementById("itv-create-name") as HTMLInputElement | null;
            input?.focus();
            input?.select();
          }}
          onCloseAutoFocus={(e) => {
            if (focus.current?.isConnected) {
              e.preventDefault();
              focus.current.focus();
            }
          }}
        >
          <Start {...props} back={() => onOpenChange(false)} onBusy={setBusy} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
