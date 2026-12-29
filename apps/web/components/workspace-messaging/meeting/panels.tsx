"use client";
import * as React from "react";
import {
  ArrowDown,
  Hand,
  LockKeyhole,
  Mic,
  MicOff,
  Search,
  Send,
  Video,
  VideoOff,
  X,
} from "lucide-react";
import { listRoomMessages, sendRoomMessage, type WorkspaceMessage } from "@/lib/workspace-messaging/api";
import { meetingDigest, segmentKey } from "@/lib/workspace-messaging/meeting-report";
import type { LiveCaption } from "./use-live-captions";
import type { CallState } from "@/lib/workspace-messaging/meeting-call";
import { elapsed, initials } from "./common";

const tabs = ["转录", "纪要", "成员", "聊天"] as const;
export type Tab = (typeof tabs)[number];
function Chat({ token, roomId }: { token: string; roomId: string }) {
  const [input, setInput] = React.useState("");
  const [messages, setMessages] = React.useState<WorkspaceMessage[]>([]);
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const box = React.useRef<HTMLDivElement>(null);
  const [version, refresh] = React.useReducer((i: number) => i + 1, 0);
  React.useEffect(() => {
    const ac = new AbortController();
    async function load() {
      try {
        const list = await listRoomMessages(token, roomId, { limit: 50 }, ac.signal);
        if (!ac.signal.aborted) setMessages(list.items.filter((m) => !m.deletedAt));
      } catch {
        if (!ac.signal.aborted) setError("暂时无法同步聊天消息。");
      }
    }
    void load();
    const timer = setInterval(() => void load(), 5000);
    return () => {
      ac.abort();
      clearInterval(timer);
    };
  }, [token, roomId, version]);
  const lastMessageId = messages.at(-1)?.messageId;
  React.useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [lastMessageId]);
  const submit = async () => {
    if (busy || !input.trim()) return;
    setBusy(true);
    try {
      await sendRoomMessage(token, roomId, { clientMessageId: crypto.randomUUID(), text: input.trim() });
      setInput("");
      setError("");
      refresh();
    } catch {
      setError("发送失败，请重试。");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mt-chat">
      <span className="mt-live-line">消息会同步到原会话，所有会话成员可见</span>
      <div ref={box}>
        {messages.map((m) => (
          <p key={m.messageId}>
            <b>{m.authorDisplayName || "会话成员"}</b>
            <br />
            {m.text}
          </p>
        ))}
      </div>
      {error && (
        <p className="mp-status" role="alert">
          {error}
        </p>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <input
          aria-label="发送到原会话"
          placeholder="发送到原会话"
          disabled={busy}
          maxLength={10000}
          value={input}
          onChange={(e) => setInput(e.target.value)}
        />
        <button type="submit" disabled={busy || !input.trim()} aria-label="发送">
          <Send size={16} />
        </button>
      </form>
    </div>
  );
}
function Notes({ state }: { state: CallState }) {
  const report = React.useMemo(() => meetingDigest(state.segments), [state.segments]);
  return (
    <div className="mt-summary">
      <header>
        <b>会议纪要</b>
        <small>根据已转录发言实时提取</small>
      </header>
      {!report.highlights.length ? (
        <p className="mt-none">还没有可整理的发言。</p>
      ) : (
        <>
          <h3>讨论要点</h3>
          {report.highlights.map((r) => (
            <p key={r.text}>{r.text}</p>
          ))}
          <h3>关键决策 · {report.decisions.length}</h3>
          {report.decisions.map((r) => (
            <p key={r.text}>{r.text}</p>
          ))}
          <h3>待办事项 · {report.tasks.length}</h3>
          {report.tasks.map((r) => (
            <p key={r.text}>
              {r.text} · {r.owner}
            </p>
          ))}
        </>
      )}
    </div>
  );
}
function Transcript({ state, self, live }: { live: LiveCaption[]; state: CallState; self: string }) {
  const [search, setSearch] = React.useState(false);
  const [q, setQ] = React.useState("");
  const [paused, setPaused] = React.useState(false);
  const list = React.useRef<HTMLDivElement>(null);
  const segments = state.segments.filter((s) =>
    (s.text + s.displayName).toLowerCase().includes(q.toLowerCase()),
  );
  const following = () => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  };
  React.useEffect(() => {
    if (!paused && !q) following();
  }, [state.interim, state.segments, live, paused, q]);
  return (
    <div className="mt-transcript">
      <div className="mt-live-line">
        {search ? (
          <input
            aria-label="搜索发言"
            placeholder="搜索姓名或内容"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        ) : (
          <>
            <span>
              {state.asrError
                ? "转录异常"
                : !state.record
                  ? "未转录我的发言"
                  : !state.media.mic
                    ? "开麦后转录"
                    : state.listening
                      ? "正在转录"
                      : "准备中，连接后开始记录"}
            </span>
            {state.segments.length} 条
          </>
        )}
        <button
          aria-label={search ? "关闭搜索" : "搜索转录"}
          onClick={() => {
            setQ("");
            setSearch(!search);
          }}
        >
          {search ? <X size={15} /> : <Search size={15} />}
        </button>
      </div>
      <div
        className="mt-texts"
        data-testid="meeting-transcript"
        ref={list}
        onScroll={(e) => {
          const t = e.currentTarget;
          setPaused(t.scrollHeight - t.scrollTop - t.clientHeight > 45);
        }}
      >
        {!segments.length && (!live.length || q) && !state.interim && (
          <p className="mt-none">
            {q
              ? "未找到匹配的发言"
              : state.record
                ? "等待已授权成员发言…"
                : "开启转录并打开麦克风后，你的发言会显示在这里。其他成员需各自开启。"}
          </p>
        )}
        {segments.map((s, i) => (
          <article
            key={segmentKey(s)}
            className={!state.interim && i === segments.length - 1 ? "latest" : ""}
          >
            <div className="mt-person">
              <span className="mt-initial">{initials(s.displayName)}</span>
              <strong>{s.displayName}</strong>
              <span>{elapsed(s.startMs)}</span>
            </div>
            <p>{s.text}</p>
          </article>
        ))}
        {!q &&
          live.map((s) => (
            <article className="latest" data-testid="remote-caption" key={s.userId}>
              <div className="mt-person">
                <span className="mt-initial">{initials(s.name)}</span>
                <strong>{s.name}</strong>
                <span>识别中</span>
              </div>
              <p>
                {s.text}
                <i className="mt-cursor" />
              </p>
            </article>
          ))}
        {!q && state.interim && (
          <article className="latest">
            <div className="mt-person">
              <span className="mt-initial">我</span>
              <strong>{self}</strong>
              <span>识别中</span>
            </div>
            <p>
              {state.interim}
              <i className="mt-cursor" />
            </p>
          </article>
        )}
      </div>
      {paused && !q && (
        <button
          className="mt-jump"
          onClick={() => {
            setPaused(false);
            following();
          }}
        >
          <ArrowDown size={14} />
          回到最新
        </button>
      )}
      <div className="mt-panel-foot">
        <LockKeyhole size={14} />
        仅参会人可见 · 会后自动整理报告
      </div>
    </div>
  );
}

export function Panels({
  token,
  state,
  tab,
  select,
  selfId,
  invite,
  consent,
  live,
}: {
  live: LiveCaption[];
  consent: React.ReactNode;
  token: string;
  state: CallState;
  tab: Tab;
  select: (tab?: Tab) => void;
  selfId: string;
  invite: () => void;
}) {
  const { session } = state;
  return (
    <aside className="mt-aside" aria-label="会议侧栏">
      <header>
        {tabs.map((t) => (
          <button key={t} aria-pressed={tab === t} onClick={() => select(t)}>
            {t}
          </button>
        ))}
        <button aria-label="关闭侧栏" onClick={() => select()}>
          <X size={18} />
        </button>
      </header>
      {tab === "转录" ? (
        <Transcript
          live={live}
          state={state}
          self={session.participants.find((p) => p.userId === selfId)?.displayName ?? "我"}
        />
      ) : tab === "纪要" ? (
        <Notes state={state} />
      ) : tab === "聊天" ? (
        <Chat token={token} roomId={session.roomId} />
      ) : (
        <div className="mt-members">
          <h3>参会成员 · {session.participants.length} 人</h3>
          {session.participants.map((p) => (
            <div key={p.userId}>
              <span className="mt-person">
                <span className="mt-initial">{initials(p.displayName)}</span>
                {p.displayName}
                {p.userId === selfId ? "（我）" : ""}
                {p.userId === (session.hostUserId ?? session.startedByUserId) ? " · 主持人" : ""}
              </span>
              {p.handRaised && <Hand />}
              {p.record && <small>转录</small>}
              {p.muted ? <MicOff /> : <Mic />}
              {p.cameraOn ? <Video /> : <VideoOff />}
            </div>
          ))}
          <button className="mp-primary" onClick={invite}>
            邀请会话成员
          </button>
        </div>
      )}
      {tab === "转录" && consent}
    </aside>
  );
}
