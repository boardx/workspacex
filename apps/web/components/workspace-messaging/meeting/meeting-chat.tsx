import * as React from "react";
import { ArrowDown, Send } from "lucide-react";
import { listRoomMessages, sendRoomMessage, type WorkspaceMessage } from "@/lib/workspace-messaging/api";
import "./interaction.css";

// Owned by Stage, so minimizing or closing the sidebar doesn't destroy a pending send.
export function useChatDraft(token: string, roomId: string) {
  const [input, setInput] = React.useState("");
  const [failed, setFailed] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [sent, markSent] = React.useReducer((n: number) => n + 1, 0);
  const retry = React.useRef<{ clientMessageId: string; text: string } | undefined>(undefined);
  const sending = React.useRef(false);
  const submit = async () => {
    const text = input.trim();
    if (sending.current || !text) return;
    sending.current = true;
    setBusy(true);
    try {
      if (retry.current?.text !== text) retry.current = { clientMessageId: crypto.randomUUID(), text };
      await sendRoomMessage(token, roomId, retry.current);
      retry.current = undefined;
      setInput("");
      setFailed(false);
      markSent();
    } catch {
      setFailed(true);
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };
  return {
    input,
    busy,
    failed,
    sent,
    submit,
    edit: (text: string) => {
      setInput(text);
      setFailed(false);
    },
  };
}
export type ChatDraft = ReturnType<typeof useChatDraft>;

export function Chat({
  token,
  roomId,
  roomName,
  selfId,
  draft,
}: {
  token: string;
  roomId: string;
  roomName: string;
  selfId: string;
  draft: ChatDraft;
}) {
  const { input, busy, failed: sendFailed, submit } = draft;
  const following = React.useRef(true);
  const [unread, setUnread] = React.useState(0);
  const lastSequence = React.useRef(0);
  const latest = () => {
    following.current = true;
    setUnread(0);
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  };
  const [messages, setMessages] = React.useState<WorkspaceMessage[] | null>(null);
  const [syncFailed, setSyncFailed] = React.useState(false);
  const box = React.useRef<HTMLDivElement>(null);
  const [version, refresh] = React.useReducer((i: number) => i + 1, 0);
  React.useEffect(() => {
    const ac = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function load() {
      try {
        const list = await listRoomMessages(token, roomId, { limit: 50 }, ac.signal);
        if (ac.signal.aborted) return;
        setMessages(list.items.filter((m) => !m.deletedAt));
        setSyncFailed(false);
      } catch {
        if (!ac.signal.aborted) setSyncFailed(true);
      } finally {
        if (!ac.signal.aborted) timer = setTimeout(() => void load(), 5000);
      }
    }
    void load();
    return () => {
      ac.abort();
      clearTimeout(timer);
    };
  }, [token, roomId, version, draft.sent]);
  React.useEffect(() => {
    following.current = true;
    setUnread(0);
  }, [draft.sent]);
  React.useLayoutEffect(() => {
    if (!messages) return;
    const last = messages.at(-1)?.sequence ?? 0;
    if (last <= lastSequence.current) return;
    if (following.current) latest();
    else {
      const count = messages.filter((m) => m.sequence > lastSequence.current).length;
      setUnread((n) => n + count);
    }
    lastSequence.current = last;
  }, [messages]);
  return (
    <div className="mt-chat">
      <div
        ref={box}
        tabIndex={0}
        aria-label="会话消息"
        role="region"
        onScroll={(e) => {
          const el = e.currentTarget;
          following.current = el.scrollHeight - el.scrollTop - el.clientHeight < 28;
          if (following.current) setUnread(0);
        }}
      >
        {!messages?.length && !syncFailed && (
          <span className="mt-none" role="status">
            {messages ? "这个会话还没有消息" : "正在同步会话消息…"}
          </span>
        )}
        {messages?.map((m) => (
          <p key={m.messageId}>
            <b>{m.authorUserId === selfId ? "我" : m.authorDisplayName || "会话成员"}</b>
            <time dateTime={m.createdAt} title={new Date(m.createdAt).toLocaleString("zh-CN")}>
              {new Date(m.createdAt).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}
            </time>
            <span>{m.text}</span>
          </p>
        ))}
      </div>
      {unread > 0 && (
        <button className="mt-latest" onClick={latest}>
          <ArrowDown size={14} />
          {unread} 条新消息 · 回到底部
        </button>
      )}
      {syncFailed && (
        <p className="mp-status" role="alert">
          暂时无法同步会话消息。
          <button
            type="button"
            onClick={() => {
              setSyncFailed(false);
              refresh();
            }}
          >
            重试
          </button>
        </p>
      )}
      {sendFailed && (
        <p className="mp-status" role="alert">
          发送失败，消息已保留，请重试。
        </p>
      )}
      <p className="mt-audience">
        <b title={roomName}>发送到 {roomName || "原会话"}</b>
        所有会话成员可见，包括未参会的成员
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <textarea
          rows={2}
          aria-label={"发送到 " + (roomName || "原会话")}
          placeholder="输入消息，Shift + Enter 换行"
          readOnly={busy}
          maxLength={10000}
          value={input}
          onChange={(e) => draft.edit(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing || e.keyCode === 229) return;
            e.preventDefault();
            if (!e.repeat) void submit();
          }}
        />
        <button type="submit" disabled={busy || !input.trim()} aria-label={sendFailed ? "重新发送" : "发送"}>
          <Send size={16} />
        </button>
      </form>
    </div>
  );
}
