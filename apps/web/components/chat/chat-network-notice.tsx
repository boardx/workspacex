"use client";
import * as React from "react";
import { useI18n } from "@/lib/i18n/provider";

export function ChatNetworkNotice({ offline, draft, storedForTab, editor }: {
  offline: boolean;
  draft: string;
  storedForTab: boolean;
  editor: React.RefObject<HTMLTextAreaElement | null>;
}) {
  const { t } = useI18n();
  const wasOffline = React.useRef(offline);
  const [reconnected, setReconnected] = React.useState(false);
  const [copied, setCopied] = React.useState<boolean | null>(null);
  const hasText = draft.length > 0;

  React.useEffect(() => {
    const restored = wasOffline.current && !offline && hasText;
    wasOffline.current = offline;
    setReconnected(restored);
    if (!restored) return;
    const timer = window.setTimeout(() => setReconnected(false), 4000);
    return () => window.clearTimeout(timer);
  }, [offline, hasText]);
  React.useEffect(() => { setCopied(null); }, [draft, offline]);

  const copyDraft = async () => {
    const input = editor.current;
    if (!input || input.value !== draft) return;
    try {
      await navigator.clipboard.writeText(draft);
      if (input === editor.current && input.value === draft) setCopied(true);
    } catch {
      if (input !== editor.current || input.value !== draft) return;
      input.focus();
      input.select();
      setCopied(false);
    }
  };

  if (!offline) return reconnected && hasText ? (
    <p role="status" data-testid="chat-online-notice" className="mt-1 text-center text-12 text-muted-foreground">
      {t("chatEntry.reconnected")}
    </p>
  ) : null;
  return (
    <div role="status" data-testid="chat-offline-notice" className="mt-1 flex min-w-0 items-center justify-center gap-2 text-12 text-muted-foreground">
      <span>{t(!hasText ? "chatEntry.offline" : storedForTab ? "chatEntry.offlineTab" : "chatEntry.offlineMemory")}
        {copied === false && <> {t("chatEntry.copyManually")}</>}
      </span>
      {hasText && !storedForTab && (
        <button type="button" onClick={() => void copyDraft()} data-testid="chat-copy-offline-draft"
          className="transition-colors duration-fast min-h-11 shrink-0 rounded-control px-2 text-card-foreground underline underline-offset-2 hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">
          {t(copied ? "chatEntry.draftCopied" : "chatEntry.copyDraft")}
        </button>
      )}
    </div>
  );
}
