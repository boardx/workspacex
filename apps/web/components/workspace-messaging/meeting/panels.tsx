"use client";
import * as React from "react";
import {
  ArrowDown,
  ChevronDown,
  ChevronUp,
  Delete,
  Pause,
  Play,
  ChevronRight,
  ListChecks,
  Target,
  LockKeyhole,
  Search,
  X,
} from "lucide-react";
import { Chat, useChatDraft, type ChatDraft } from "./meeting-chat";
import { Participants } from "./participants";
import { meetingDigest, segmentKey } from "@/lib/workspace-messaging/meeting-report";
import type { LiveCaption } from "./use-live-captions";
import type { CallState } from "@/lib/workspace-messaging/meeting-call";
import { elapsed, initials } from "./common";
import { useMeetingTasks } from "./meeting-task-provider";
import { CopyTranscript, SpeakerFilter, highlight, quote, useTranscriptSearch } from "./transcript-tools";
import "./panels.css";

const tabs = ["转录", "纪要", "成员", "聊天"] as const;
export type Tab = (typeof tabs)[number];
function Notes({ state, pending, jump }: {
  state: CallState;
  pending: boolean;
  jump: (key: string) => void;
}) {
  const { checked, toggleTask } = useMeetingTasks(state.session.huddleId);
  const cite = (source: CallState["segments"][number]) => (
    <button className="mt-citation"
      aria-label={"定位原文 " + elapsed(source.startMs) + " · " + source.displayName}
      onClick={() => jump(segmentKey(source))}>
      {source.displayName} · {elapsed(source.startMs)}<ChevronRight size={12} />
    </button>
  );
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
            <p key={r.key}>{r.text} {cite(r.source)}</p>
          ))}
          <h3><Target size={16} /> 关键决策 · {report.decisions.length}</h3>
          {report.decisions.map((r) => (
            <p key={r.key}>{r.text} {cite(r.source)}</p>
          ))}
          <h3><ListChecks size={16} /> 待办事项 · {report.tasks.filter(checked).length} / {report.tasks.length}</h3>
          {report.tasks.map((r) => (
            <div className="mt-action" key={r.key}>
              <label>
                <input type="checkbox" checked={checked(r)} onChange={() => toggleTask(r)} />
                <span>{r.text}</span>
              </label>
              <small>{r.owner} · {r.due} {cite(r.source)}</small>
            </div>
          ))}
          {!!report.questions.length && (
            <>
              <h3>待确认 · {report.questions.length}</h3>
              {report.questions.map((r) => (
                <p key={r.key}>{r.text} {cite(r.source)}</p>
              ))}
            </>
          )}
        </>
      )}
    </div>
  );
}
function Transcript({ state, selfId, live, cited, clear, hidden }: {
  hidden?: boolean;
  live: LiveCaption[];
  state: CallState;
  selfId: string;
  cited?: string;
  clear: () => void;
}) {
  const [search, setSearch] = React.useState(false);
  const { query, setQuery, speaker, setSpeaker, term, matched: segments, reset } = useTranscriptSearch(state.segments);
  const [focus, setFocus] = React.useState(0);
  const [pause, setPause] = React.useState<{ at: number; manual: boolean } | null>(
    cited ? { at: state.segments.length, manual: true } : null,
  );
  const list = React.useRef<HTMLDivElement>(null);
  const input = React.useRef<HTMLInputElement>(null);
  const searchButton = React.useRef<HTMLButtonElement>(null);
  const self = state.session.participants.find((p) => p.userId === selfId)?.displayName ?? "我";
  const recognizing = live.length + Number(!!state.interim);
  const { confirming } = state;
  const current = Math.min(focus, Math.max(0, segments.length - 1));
  const selected = search && segments[current] ? segmentKey(segments[current]) : "";
  const unread = pause ? Math.max(0, state.segments.length - pause.at) : 0;
  const following = () => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  };
  const resume = () => { clear(); setPause(null); following(); };
  const changeSearch = () => {
    reset();
    setFocus(0);
    clear();
    setSearch(!search);
    if (search) searchButton.current?.focus();
  };
  const step = (by: number) => {
    if (segments.length) setFocus((current + by + segments.length) % segments.length);
  };
  React.useLayoutEffect(() => {
    if (search && !hidden) input.current?.focus();
  }, [search, hidden]);
  React.useLayoutEffect(() => {
    if (hidden || (!cited && !selected)) return;
    list.current?.querySelector("[data-cited=true], [data-hit=true]")?.scrollIntoView?.({ block: "center" });
  }, [selected, cited, hidden]);
  React.useEffect(() => {
    if (!hidden && !cited && !pause && !search) following();
  }, [state.interim, confirming, state.segments, live, pause, search, cited, hidden]);
  return (
    <div className="mt-transcript" data-search={search}
      onKeyDown={(e) => {
        if (search && e.key === "Escape" && !e.nativeEvent.isComposing) {
          e.preventDefault();
          e.stopPropagation();
          changeSearch();
        }
      }}
    >
      <div className="mt-live-line">
        {search ? (
          <>
            <input
              ref={input}
              aria-label="搜索发言"
              placeholder="搜索已定稿的姓名或内容"
              value={query}
              onChange={(e) => { setQuery(e.target.value); setFocus(0); }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  step(e.shiftKey ? -1 : 1);
                }
              }}
            />
            {query && (
              <button aria-label="清除关键词" title="清除关键词"
                onClick={() => { setQuery(""); setFocus(0); input.current?.focus(); }}>
                <Delete size={15} />
              </button>
            )}
          </>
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
            <button
              aria-label={pause ? "恢复跟随" : "暂停跟随"}
              title={pause ? "恢复跟随最新发言" : "暂停跟随，继续转录"}
              onClick={() => pause ? resume() : setPause({ at: state.segments.length, manual: true })}
            >
              {pause ? <Play size={14} /> : <Pause size={14} />}
            </button>
          </>
        )}
        <button ref={searchButton} aria-label={search ? "关闭搜索" : "搜索转录"}
          title={search ? "关闭搜索 (Esc)" : "搜索转录"} onClick={changeSearch}>
          {search ? <X size={15} /> : <Search size={15} />}
        </button>
      </div>
      {search && (
        <div className="mt-live-filters">
          <SpeakerFilter segments={state.segments} speaker={speaker}
            change={(id) => { setSpeaker(id); setFocus(0); }} />
          <span aria-live="polite">{segments.length ? current + 1 : 0} / {segments.length} 条</span>
          <button aria-label="上一条匹配" title="上一条 (Shift + Enter)"
            disabled={segments.length < 2} onClick={() => step(-1)}><ChevronUp size={16} /></button>
          <button aria-label="下一条匹配" title="下一条 (Enter)"
            disabled={segments.length < 2} onClick={() => step(1)}><ChevronDown size={16} /></button>
        </div>
      )}
      <div
        className="mt-texts"
        data-testid="meeting-transcript"
        ref={list}
        onScroll={(e) => {
          if (search || pause?.manual || cited) return;
          const t = e.currentTarget;
          if (t.scrollHeight - t.scrollTop - t.clientHeight > 45) {
            if (!pause) setPause({ at: state.segments.length, manual: false });
          } else setPause(null);
        }}
      >
        {!segments.length && (search || (!recognizing && !confirming)) && (
          <p className="mt-none">
            {search
              ? "未找到匹配的定稿"
              : state.record
                ? "等待已授权成员发言…"
                : "开启转录并打开麦克风后，你的发言会显示在这里。其他成员需各自开启。"}
          </p>
        )}
        {segments.map((s, i) => (
          <article
            key={segmentKey(s)}
            data-cited={segmentKey(s) === cited}
            data-hit={search && current === i}
            className={!search && !recognizing && !confirming && i === segments.length - 1 ? "latest" : ""}
          >
            <div className="mt-person">
              <span className="mt-initial">{s.userId === selfId ? "我" : initials(s.displayName)}</span>
              <strong>{highlight(s.displayName, term)}</strong>
              <CopyTranscript compact text={quote(s)} label={"复制发言 " + s.displayName + " " + elapsed(s.startMs)} />
              <span>{elapsed(s.startMs)}</span>
            </div>
            <p>{highlight(s.text, term)}</p>
          </article>
        ))}
        {!search && confirming && (
          <article className="latest">
            <div className="mt-person">
              <span className="mt-initial">我</span>
              <strong>{self}</strong>
              <span>{confirming.segmentId ? (state.unsaved ? "尚未同步" : "保存中") : "正在确认上一段"}</span>
            </div>
            <p>{confirming.text}</p>
          </article>
        )}
        {!search &&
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
        {!search && state.interim && (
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
      {(pause || cited) && !search && (
        <button className="mt-jump" onClick={resume}>
          <ArrowDown size={14} />
          {unread > 0 && unread + " 条新发言 · "}回到最新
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
  hidden,
  draft, pin, togglePin, participants, moderate,
  token,
  state,
  tab,
  select,
  selfId,
  invite,
  consent,
  live,
}: {
  hidden?: boolean;
  live: LiveCaption[];
  consent: React.ReactNode;
  token: string;
  state: CallState;
  tab: Tab;
  draft?: ChatDraft;
  pin?: string;
  togglePin?: (id: string) => void;
  participants?: CallState["session"]["participants"];
  moderate?: React.ComponentProps<typeof Participants>["moderate"];
  select: (tab?: Tab) => void;
  selfId: string;
  invite: () => void;
}) {
  const { session } = state;
  const [cited, setCited] = React.useState<string>();
  const localDraft = useChatDraft(token, session.roomId);
  return (
    <aside className="mt-aside" hidden={hidden} aria-label="会议侧栏">
      <header>
        {tabs.filter((t) => consent === null ? t === "成员" : t !== "聊天" || !session.standalone).map((t) => (
          <button key={t} aria-pressed={tab === t} onClick={() => { setCited(undefined); select(t); }}>
            {t === "转录" ? "实时转录" : t === "纪要" ? "会议纪要" : t}
          </button>
        ))}
        <button aria-label="关闭侧栏" onClick={() => select()}>
          <X size={18} />
        </button>
      </header>
      {tab === "转录" ? (
        <Transcript hidden={hidden} live={live} state={state} selfId={selfId} cited={cited} clear={() => setCited(undefined)} />
      ) : tab === "纪要" ? (
        <Notes state={state} pending={!!(state.interim || state.confirming || live.length)}
          jump={(key) => { setCited(key); select("转录"); }} />
      ) : tab === "聊天" && !session.standalone ? (
        <Chat key={session.roomId} selfId={selfId} draft={draft ?? localDraft} token={token} roomId={session.roomId} roomName={session.roomName} />
      ) : (
        <Participants people={participants ?? session.participants} selfId={selfId} moderate={moderate}
          legacyScreenIds={state.media.legacyScreenIds}
          hostId={session.hostUserId ?? session.startedByUserId} invite={invite} pin={pin} togglePin={togglePin} />
      )}
      {tab === "转录" && consent}
    </aside>
  );
}
