"use client";

import * as React from "react";
import { listMessages, type DurableMessage } from "@/lib/live-chat";
import { Button } from "@/components/ui/button";

/** Read the original thread resolved for this card, including messages sent before the guided interview. */
export function AidtInterviewChatHistory({ threadId, token, initiallyOpen }: {
  threadId: string; token: string; initiallyOpen: boolean;
}) {
  const [messages, setMessages] = React.useState<DurableMessage[]>([]);
  const [cursor, setCursor] = React.useState<string>();
  const [next, setNext] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(true);
  const [failed, setFailed] = React.useState(false);
  const [attempt, retry] = React.useReducer(n => n + 1, 0);
  React.useEffect(() => {
    let current = true;
    setBusy(true);
    setFailed(false);
    void listMessages(threadId, { cursor, limit: 30 }, token).then(page => {
      if (!current) return;
      setMessages(old => cursor ? [...old, ...page.messages] : page.messages);
      setNext(page.nextCursor);
    }).catch(() => { if (current) setFailed(true); })
      .finally(() => { if (current) setBusy(false); });
    return () => { current = false; };
  }, [threadId, token, cursor, attempt]);
  if (!messages.length && !failed) return null;
  return <details open={initiallyOpen || undefined} className="max-h-[38%] shrink-0 overflow-y-auto border-b border-border-subtle px-4 py-2 text-13">
    <summary className="cursor-pointer font-medium">本卡历史对话</summary>
    <ol className="space-y-3 py-3">{messages.map(message => <li key={message.id}>
      <p className="text-12 text-muted-foreground">{message.authorKind === "human" ? "小组成员" : "引导师"}</p>
      <p className="whitespace-pre-wrap break-words">{message.text}</p>
      {message.attachments?.map(file => <span className="block text-12" key={file.id}>{file.filename}</span>)}
    </li>)}</ol>
    {failed ? <p role="alert">历史对话暂时无法读取。<Button size="sm" variant="ghost" onClick={retry}>重试</Button></p>
      : next && <Button size="sm" variant="ghost" disabled={busy} onClick={() => setCursor(next)}>继续查看历史消息</Button>}
  </details>;
}
