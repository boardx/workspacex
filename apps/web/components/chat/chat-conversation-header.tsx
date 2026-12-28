"use client";

import * as React from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { ChevronDown, Lock, X } from "lucide-react";
import { useI18n } from "@/lib/i18n/provider";

/** Only controls intercept input. The conversation can scroll under the fade. */
export function ChatConversationHeader({ title, project, sidebarToggle, share, contextTarget, overviewTarget }: {
  title: string;
  project: boolean;
  sidebarToggle: React.ReactNode;
  share: React.ReactNode;
  contextTarget: React.Ref<HTMLDivElement>;
  overviewTarget?: React.Ref<HTMLSpanElement>;
}) {
  const { t } = useI18n();
  return (
    <div
      data-testid="copilotkit-v2-thread-topbar"
      className="pointer-events-none absolute inset-x-0 top-0 z-10 flex h-14 items-center gap-1 bg-gradient-to-b from-card via-card/90 to-transparent pl-12 pr-2 md:px-4"
    >
      {sidebarToggle && <div className="pointer-events-auto hidden shrink-0 rounded-lg bg-card/80 backdrop-blur-md md:block">{sidebarToggle}</div>}
      <div className="pointer-events-auto relative min-w-0">
        <Dialog.Root modal={false}>
          <Dialog.Trigger
            data-testid="chat-context-toggle"
            aria-label={title + ' · ' + t("chatEntry.context")}
            title={title}
            className="flex h-10 max-w-full items-center gap-1 rounded-xl bg-muted/90 px-2 md:h-9 md:gap-2 md:px-3 text-card-foreground backdrop-blur-md transition-colors hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-secondary"
          >
            <span className="max-w-80 truncate text-14 font-semibold md:text-16" data-testid="copilotkit-v2-thread-topbar-title">{title}</span>
            <ChevronDown aria-hidden className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          </Dialog.Trigger>
          <Dialog.Content aria-describedby={undefined} className="absolute left-0 top-full mt-1 max-h-[calc(100dvh-5rem)] w-72 max-w-[calc(100vw-5rem)] overflow-y-auto overscroll-contain rounded-xl border border-border-subtle bg-card p-4 shadow-lg">
            <div className="flex items-start gap-2">
              <Dialog.Title className="min-w-0 flex-1 break-words text-14 font-semibold">{title}</Dialog.Title>
              <Dialog.Close aria-label={t("common.close")} className="-mr-2 -mt-2 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors duration-fast hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring md:h-8 md:w-8">
                <X aria-hidden className="h-4 w-4" />
              </Dialog.Close>
            </div>
            <div className="mt-2 flex items-center gap-1.5 text-12 text-muted-foreground" data-testid="copilotkit-v2-thread-topbar-visibility">
              <Lock aria-hidden className="h-3.5 w-3.5" />
              {t(project ? "chatEntry.projectVisibility" : "chatEntry.privateVisibility")}
            </div>
            <div ref={contextTarget} className="mt-3 empty:hidden" />
          </Dialog.Content>
        </Dialog.Root>
      </div>
      <div className="pointer-events-auto ml-auto flex shrink-0 items-center gap-1 rounded-xl bg-card/80 backdrop-blur-md">
        {share}
        {overviewTarget && <span ref={overviewTarget} className="flex empty:hidden" />}
      </div>
    </div>
  );
}
