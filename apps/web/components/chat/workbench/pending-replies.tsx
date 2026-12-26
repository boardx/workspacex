"use client";

import { ArrowDown, ArrowUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { QueuedReply } from "@/lib/chat-workbench/use-running-reply";
import { useI18n } from "@/lib/i18n/provider";

export function PendingReplies({ items, failed, retry, move, cancel }: {
  items: readonly QueuedReply[];
  failed: boolean;
  retry: () => void;
  move: (id: string, direction: -1 | 1) => void;
  cancel: (entry: QueuedReply) => void;
}) {
  const { t } = useI18n();
  if (!items.length) return null;
  return (
    <section aria-label={t("chatInteractions.queuedMessages")} data-testid="chat-task-workbench-composer-queued-reply"
      className="min-w-0 rounded-container border p-2 text-12">
      <div className="flex items-center justify-between gap-2 px-1 text-muted-foreground" role="status">
        {failed ? t("chatComposer.queuedRetained") : t("chatInteractions.queued")}
        {failed ? <Button type="button" size="sm" variant="ghost" onClick={retry}>{t("ui.retry")}</Button> : null}
      </div>
      <ol className="max-h-40 overflow-y-auto">
        {items.map((item, i) => (
          <li key={item.id} className="flex items-center gap-1 px-1">
            <span className="shrink-0 text-muted-foreground tabular-nums">{i + 1}.</span>
            <span className="min-w-0 flex-1 whitespace-pre-wrap break-words">{item.text}</span>
            {items.length > 1 ? <>
              <Button type="button" variant="ghost" size="sm" className="shrink-0 px-2"
                aria-label={t("chatInteractions.queueUp", { index: i + 1 })} disabled={i === 0}
                onClick={() => move(item.id, -1)}><ArrowUp aria-hidden className="h-4 w-4" /></Button>
              <Button type="button" variant="ghost" size="sm" className="shrink-0 px-2"
                aria-label={t("chatInteractions.queueDown", { index: i + 1 })} disabled={i === items.length - 1}
                onClick={() => move(item.id, 1)}><ArrowDown aria-hidden className="h-4 w-4" /></Button>
            </> : null}
            <Button type="button" variant="ghost" size="sm" className="shrink-0"
              aria-label={t("chatInteractions.queueCancel", { index: i + 1 })}
              onClick={() => cancel(item)}>{t("common.cancel")}</Button>
          </li>
        ))}
      </ol>
    </section>
  );
}
