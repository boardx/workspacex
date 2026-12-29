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
import "./panels.css";

const tabs = ["转录", "纪要", "成员", "聊天"] as const;
export type Tab = (typeof tabs)[number];
function Chat({ token, roomId, roomName }: { token: string; roomId: string; roomName: string }) {
  const [input, setInput] = React.useState("");
  const [messages, setMessages] = React.useState<WorkspaceMessage[] | null>(null);
  const [syncFailed, setSyncFailed] = React.useState(false);
  const [sendFailed, setSendFailed] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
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
  }, [token, roomId, version]);
  const lastMessageId = messages?.at(-1)?.messageId;
  React.useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [lastMessageId]);
  const submit = async () => {
    if (busy || !input.trim()) return;
    setBusy(true);
    try {
      await sendRoomMessage(token, roomId, { clientMessageId: crypto.randomUUID(), text: input.trim() });
      setInput("");
      setSendFailed(false);
      refresh();
    } catch {
      setSendFailed(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mt-chat">
      <div ref={box}>
        {!messages?.length && !syncFailed && (
          <span className="mt-none" role="status">{messages ? "这个会话还没有消息" : "正在同步会话消息…"}</span>
        )}
        {messages?.map((m) => (
          <p key={m.messageId}>
            <b>{m.authorDisplayName || "会话成员"}</b>
            <br />
            {m.text}
          </p>
        ))}
      </div>
      {syncFailed && (
        <p className="mp-status" role="alert">
          暂时无法同步会话消息。
          <button type="button" onClick={() => { setSyncFailed(false); refresh(); }}>重试</button>
        </p>
      )}
      {sendFailed && <p className="mp-status" role="alert">发送失败，消息已保留，请重试。</p>}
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
        <input
          aria-label={"发送到 " + (roomName || "原会话")}
          placeholder="输入消息"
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
function Notes({ state, pending }: { state: CallState; pending: boolean }) {
  const report = React.useMemo(() => meetingDigest(state.segments), [state.segments]);
  const latestMs = state.segments.reduce((ms, s) => Math.max(ms, s.endMs), 0);
  return (
    <div className="mt-summary">
      <header>
        <b>会议纪要</b>
        <small>已整理 {state.segments.length} 条定稿</small>
      </header>
      {state.segments.length > 0 && <small>最近发言 {elapsed(latestMs)}</small>}
      {pending && <p className="mt-none">下一段发言定稿后自动更新</p>}
      {!report.highlights.length ? (
        !pending && <p className="mt-none">还没有可整理的发言。</p>
      ) : (
        <>
          <h3>讨论要点</h3>
          {report.highlights.map((r) => (
            <p key={r.key}>{r.text}</p>
          ))}
          <h3>关键决策 · {report.decisions.length}</h3>
          {report.decisions.map((r) => (
            <p key={r.key}>{r.text}</p>
          ))}
          <h3>待办事项 · {report.tasks.length}</h3>
          {report.tasks.map((r) => (
            <p key={r.key}>
              {r.text} · {r.owner}
            </p>
          ))}
        </>
      )}
    </div>
  );
}
function Transcript({ state, selfId, live }: { live: LiveCaption[]; state: CallState; selfId: string }) {
  const [search, setSearch] = React.useState(false);
  const [q, setQ] = React.useState("");
  const [paused, setPaused] = React.useState(false);
  const list = React.useRef<HTMLDivElement>(null);
  const self = state.session.participants.find((p) => p.userId === selfId)?.displayName ?? "我";
  const keyword = q.trim().toLowerCase();
  const segments = keyword ? state.segments.filter((s) =>
    (s.text + s.displayName).toLowerCase().includes(keyword),
  ) : state.segments;
  const recognizing = live.length + Number(!!state.interim);
  const { confirming } = state;
  const following = () => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  };
  React.useEffect(() => {
    if (!paused && !keyword) following();
  }, [state.interim, confirming, state.segments, live, paused, keyword]);
  return (
    <div className="mt-transcript">
      <div className="mt-live-line">
        {search ? (
          <input
            aria-label="搜索发言"
            placeholder="搜索已定稿的姓名或内容"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        ) : (
          <>
            <span role="status">
              {state.asrError
                ? "我的转录异常"
                : !state.record
                  ? "未转录我的发言"
                  : !state.media.mic
                    ? "已静音，开麦后继续"
                    : state.listening
                      ? "正在转录我的发言"
                      : "准备转录我的发言"}
            </span>
            <span>定稿 {state.segments.length} 条{recognizing > 0 && " · 识别中 " + recognizing + " 条"}</span>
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
        {!segments.length && (keyword || (!recognizing && !confirming)) && (
          <p className="mt-none">
            {keyword
              ? "未找到匹配的定稿"
              : state.record
                ? "等待已授权成员发言…"
                : "开启转录并打开麦克风后，你的发言会显示在这里。其他成员需各自开启。"}
          </p>
        )}
        {segments.map((s, i) => (
          <article
            key={segmentKey(s)}
            className={!recognizing && !confirming && i === segments.length - 1 ? "latest" : ""}
          >
            <div className="mt-person">
              <span className="mt-initial">{s.userId === selfId ? "我" : initials(s.displayName)}</span>
              <strong>{s.displayName}</strong>
              <span>{elapsed(s.startMs)}</span>
            </div>
            <p>{s.text}</p>
          </article>
        ))}
        {!keyword && confirming && (
          <article className="latest">
            <div className="mt-person">
              <span className="mt-initial">我</span>
              <strong>{self}</strong>
              <span>{confirming.segmentId ? (state.unsaved ? "尚未同步" : "保存中") : "正在确认上一段"}</span>
            </div>
            <p>{confirming.text}</p>
          </article>
        )}
        {!keyword &&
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
        {!keyword && state.interim && (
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
      {paused && !keyword && (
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
        {state.busy
          ? "正在同步转录设置…"
          : state.record && state.media.mic && !state.asrError
            ? "停止转录不会静音，最后一句仍可能定稿"
            : "仅参会人可见 · 查看字幕不会开启转录"}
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
  const raised = session.participants.filter((p) => p.handRaised);
  const members = [...raised, ...session.participants.filter((p) => !p.handRaised)];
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
        <Transcript live={live} state={state} selfId={selfId} />
      ) : tab === "纪要" ? (
        <Notes state={state} pending={!!(state.interim || state.confirming || live.length)} />
      ) : tab === "聊天" ? (
        <Chat key={session.roomId} token={token} roomId={session.roomId} roomName={session.roomName} />
      ) : (
        <div className="mt-members">
          <h3>参会成员 · {session.participants.length} 人</h3>
          <p role="status" className="mt-raised">
            {raised.length > 0 && "已举手 " + raised.length + " 人 · " + raised.map((p) => p.displayName).join("、")}
          </p>
          {members.map((p) => {
            const name = p.displayName + (p.userId === selfId ? "（我）" : "");
            const host = p.userId === (session.hostUserId ?? session.startedByUserId);
            const status = [
              name,
              host && "主持人",
              p.handRaised && "已举手",
              p.record && "已同意转录",
              p.muted ? "已静音" : "麦克风已开",
              p.cameraOn ? "摄像头已开" : "摄像头已关",
              p.screenSharing && "正在共享屏幕",
            ].filter(Boolean).join("，");
            return (
              <div key={p.userId} role="group" aria-label={status} title={status}>
                <span className="mt-person">
                  <span className="mt-initial" aria-hidden>{initials(p.displayName)}</span>
                  <b>{name}</b>
                </span>
                {host && <small>主持人</small>}
                {p.handRaised && <Hand aria-hidden />}
                {p.record && <small>已授权转录</small>}
                {p.muted ? <MicOff aria-hidden /> : <Mic aria-hidden />}
                {p.cameraOn ? <Video aria-hidden /> : <VideoOff aria-hidden />}
              </div>
            );
          })}
          <button className="mp-primary" onClick={invite}>
            邀请会话成员
          </button>
        </div>
      )}
      {tab === "转录" && consent}
    </aside>
  );
}
