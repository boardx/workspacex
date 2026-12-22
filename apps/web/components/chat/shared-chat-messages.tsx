"use client";
import { useI18n } from "@/lib/i18n/provider";
import type { chatShare } from "@repo/contracts";
import { stripControlMarkersForDisplay } from "@/lib/chat-control-markers";
import { MarkdownProseBlock } from "./markdown-prose";
import { renderSharedCanvas } from "./shared-chat-canvas";

type ReadonlyChatMessage = Pick<chatShare.SnapshotValue["messages"][number], "authorKind" | "text" | "attachments">;

/** Both publication preview and anonymous reading display the same snapshot. */
export function SharedChatMessages({ snapshot }: { snapshot: chatShare.SnapshotValue }) {
  return <ReadonlyChatMessages messages={snapshot.messages} sharedCanvases />;
}

/** Presentation only. Messages here have no thread actions or transport identity. */
export function ReadonlyChatMessages({ messages, sharedCanvases }: {
  messages: ReadonlyArray<ReadonlyChatMessage>;
  sharedCanvases?: boolean;
}) {
  const { t } = useI18n();
  return <div className="space-y-6" data-testid="shared-chat-messages">
    {messages.map((message, index) => <article key={index} className="min-w-0 space-y-2 border-b border-border-subtle pb-6">
      <p className="text-12 font-semibold text-muted-foreground">{message.authorKind === "human" ? t("chatShare.questioner") : t("chatShare.assistant")}</p>
      <div className="min-w-0 overflow-x-auto break-words">
        <MarkdownProseBlock
          text={stripControlMarkersForDisplay(message.text)}
          testId="shared-chat-message"
          renderFence={sharedCanvases && message.authorKind === "agent" ? renderSharedCanvas : undefined}
        />
      </div>
      {message.attachments.map((a, i) => <div key={i} className="rounded-md border border-border p-3">
        {a.imageData ? (
          // Immutable raster bytes come from the reviewed snapshot; no private content endpoint.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={a.imageData} alt={a.filename} className="h-auto max-h-96 max-w-full rounded-md object-contain" loading="lazy" />
        ) : <p className="text-12 text-muted-foreground">{a.filename} · {t("chatShare.attachmentPrivate")}</p>}
      </div>)}
    </article>)}
  </div>;
}
