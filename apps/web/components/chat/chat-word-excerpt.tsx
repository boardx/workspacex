"use client";

import * as React from "react";
import { ATTACHMENT_LIMITS } from "@repo/contracts/chat-file-upload";
import { useI18n } from "@/lib/i18n/provider";

/** Only read the already-authorized local download. No signed URLs or Office HTML. */
async function readWordExcerpt(src: string, signal: AbortSignal) {
  if (!src.startsWith("blob:")) return "";
  const response = await fetch(src, { signal });
  if (!response.ok) return "";
  const blob = await response.blob();
  if (blob.size > ATTACHMENT_LIMITS.maxBytesPerFile || signal.aborted) return "";
  const { boardOfficeTextPreview } = await import("@/components/whiteboard/board-office-text-preview");
  const bytes = await blob.arrayBuffer();
  if (signal.aborted) return "";
  return boardOfficeTextPreview(new Uint8Array(bytes), "word")[0]?.text ?? "";
}

export function ChatWordExcerpt({ src }: { src: string }) {
  const { t } = useI18n();
  const [excerpt, setExcerpt] = React.useState<string | null>(null);
  React.useEffect(() => {
    const controller = new AbortController();
    setExcerpt(null);
    void readWordExcerpt(src, controller.signal).catch(() => "").then((text) => {
      if (!controller.signal.aborted) setExcerpt(text);
    });
    return () => controller.abort();
  }, [src]);

  if (excerpt === null) return <p role="status" className="text-13 text-muted-foreground">{t("chatAttachments.textLoading")}</p>;
  if (!excerpt) return <p className="text-13 text-muted-foreground">{t("chatInspector.overview.wordUnavailable")}</p>;
  return (
    <article className="min-w-0 space-y-3" data-testid="chat-word-excerpt">
      <p className="text-12 text-muted-foreground">{t("chatInspector.overview.wordExcerpt")}</p>
      <div className="whitespace-pre-wrap text-14 leading-relaxed [overflow-wrap:anywhere]">{excerpt}</div>
    </article>
  );
}
