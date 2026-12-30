"use client";

import * as React from "react";
import {
  ArrowLeft,
  CalendarDays,
  Check,
  ChevronRight,
  Clock,
  Download,
  FileText,
  LockKeyhole,
  ListChecks,
  Hash,
  Target,
  MessageSquareText,
  Search,
  Send,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { ApiError } from "@/lib/api-client";
import { sendRoomMessage } from "@/lib/workspace-messaging/api";
import {
  MEETING_FINALIZATION_MS,
  getMeeting,
  listMeetings,
  renameMeeting,
  type MeetingDetail,
  type MeetingSegment,
  type MeetingSummary,
} from "@/lib/workspace-messaging/meeting-api";
import {
  meetingDigest,
  segmentKey,
  localMeetingSummary,
} from "@/lib/workspace-messaging/meeting-report";
import { elapsed, initials, Modal } from "./common";
import { meetingCode } from "./meeting-code";
import { RenameButton, RenameMeeting } from "./rename-meeting";
import { CopyTranscript, SpeakerFilter, highlight, quote, useTranscriptSearch } from "./transcript-tools";
import { useMeetingTasks } from "./meeting-task-provider";

const retryDelays = [400, 1000, 2000];
const noDecisions = "未识别到明确决策。";
const noTasks = "未识别到明确待办。";

function date(s: string) {
  return new Date(s).toLocaleString("zh-CN", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function History({
  token,
  roomId,
  open,
  close,
}: {
  token: string;
  roomId: string;
  open: (id: string) => void;
  close: () => void;
}) {
  const [items, setItems] = React.useState<MeetingSummary[]>();
  const [query, setQuery] = React.useState("");
  const [failed, setFailed] = React.useState(false);
  const [retry, setRetry] = React.useState(0);
  React.useEffect(() => {
    const ac = new AbortController();
    setFailed(false);
    setItems(undefined);
    void listMeetings(token, roomId, ac.signal)
      .then((all) => {
        if (!ac.signal.aborted) setItems(all.filter((h) => h.endedAt || h.interrupted));
      })
      .catch(() => {
        if (!ac.signal.aborted) setFailed(true);
      });
    return () => ac.abort();
  }, [token, roomId, retry]);
  const term = query.trim().toLowerCase();
  const code = term.replace(/[\s-]/g, "");
  const matches = items?.filter(
    (m) =>
      m.title.toLowerCase().includes(term) ||
      (/^\d{9}$/.test(code) && meetingCode(m.planId ?? m.huddleId).replaceAll(" ", "") === code) ||
      m.participants.some((p) => p.displayName.toLowerCase().includes(term)),
  );
  return (
    <Modal title="历史会议" close={close}>
      <div className="mp-history">
        <p>本会话中你参加过的已结束会议</p>
        {!!items?.length && (
          <input
            type="search"
            aria-label="搜索历史会议"
            placeholder="搜索会议主题、参会人或会议号"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        )}
        {failed ? (
          <button className="mp-secondary" onClick={() => setRetry((n) => n + 1)}>
            加载失败，重试
          </button>
        ) : !items ? (
          <p role="status">正在查找会议…</p>
        ) : !items.length ? (
          <div className="mp-empty">
            <FileText />
            还没有会议报告
          </div>
        ) : !matches?.length ? (
          <p role="status">没有匹配的会议</p>
        ) : (
          matches.map((m) => (
            <button key={m.huddleId} className="mp-history-row" onClick={() => open(m.huddleId)}>
              <span className="mp-history-icon">
                <FileText size={18} />
              </span>
              <span>
                {m.title}
                <small>
                  {meetingCode(m.planId ?? m.huddleId)} · {date(m.startedAt)} · {m.participants.length} 人 ·{" "}
                  {m.endedAt ? elapsed(Date.parse(m.endedAt) - Date.parse(m.startedAt)) : "会议中断"}
                </small>
              </span>
              <ChevronRight size={16} />
            </button>
          ))
        )}
      </div>
    </Modal>
  );
}

export function Report({
  token,
  id,
  selfId,
  close,
  shared,
}: {
  token: string;
  id: string;
  selfId?: string;
  close: () => void;
  shared: (roomId: string) => void;
}) {
  const [detail, setDetail] = React.useState<MeetingDetail>();
  const titleRevision = React.useRef(0);
  const [failure, setFailure] = React.useState("");
  const [retry, setRetry] = React.useState(0);
  const [settling, setSettling] = React.useState(true);
  React.useEffect(() => {
    let stopped = false;
    let request: AbortController;
    let timer: ReturnType<typeof setTimeout>;
    let deadline: number | undefined;
    setFailure("");
    setDetail(undefined);
    function retryOrFail(attempt: number, message: string) {
      const delay = retryDelays[attempt];
      if (delay === undefined) setFailure(message);
      else timer = setTimeout(() => void load(attempt + 1), delay);
    }
    async function load(attempt = 0) {
      const revision = titleRevision.current;
      request = new AbortController();
      const timeout = setTimeout(() => request.abort(), 12_000);
      try {
        const m = await getMeeting(token, id, request.signal);
        if (stopped) return;
        if (!m.endedAt && !m.interrupted) {
          retryOrFail(attempt, "尚未确认会议结束，请稍后重新加载。");
          return;
        }
        // Final transcript polling may have started before the latest title was saved.
        setDetail((current) => current?.huddleId === id && revision !== titleRevision.current
          ? { ...m, title: current.title } : m);
        // Cap synchronization to one window even if the server clock is ahead.
        const now = Date.now();
        deadline ??= m.endedAt
          ? Math.min(now, Date.parse(m.endedAt)) + MEETING_FINALIZATION_MS + 500
          : now;
        const remaining = deadline - now;
        setSettling(remaining > 0);
        if (remaining > 0) timer = setTimeout(() => void load(), Math.min(4000, remaining + 150));
      } catch (error) {
        if (stopped) return;
        if (error instanceof ApiError && [401, 403, 404].includes(error.status)) {
          setDetail(undefined);
          setFailure("无法访问会议报告，请确认使用了参会账号且仍有查看权限。");
        } else if (error instanceof ApiError && error.status < 500 && error.status !== 408) {
          setFailure("暂时无法读取会议报告，请稍后重新加载。");
        } else {
          retryOrFail(attempt, "报告加载失败，请检查网络后重试。");
        }
      } finally {
        clearTimeout(timeout);
      }
    }
    void load();
    return () => {
      stopped = true;
      request.abort();
      clearTimeout(timer);
    };
  }, [id, token, retry]);
  if (!detail || failure)
    return (
      <Modal title="会议报告" close={close}>
        <div className="mp-empty" role="status">
          {failure ? (
            <>
              <p>{failure}</p>
              <button className="mp-secondary" onClick={() => setRetry((n) => n + 1)}>
                重新加载
              </button>
            </>
          ) : (
            "正在整理会议报告…"
          )}
        </div>
      </Modal>
    );
  const rename = async (title: string) => {
    const saved = await renameMeeting(token, id, title, AbortSignal.timeout(12_000));
    titleRevision.current++;
    setDetail((current) => current?.huddleId === id ? { ...current, title: saved } : current);
    shared(detail.roomId);
  };
  return (
    <ReportContent detail={detail} token={token} close={close} shared={shared} settling={settling}
      rename={detail.endedAt && selfId && selfId === detail.startedByUserId ? rename : undefined} />
  );
}

function ReportContent({
  detail: m,
  token,
  close,
  shared,
  settling,
  rename,
}: {
  detail: MeetingDetail;
  token: string;
  close: () => void;
  shared: (roomId: string) => void;
  settling: boolean;
  rename?: (title: string) => Promise<void>;
}) {
  const { query, setQuery, speaker, setSpeaker, term, matched, reset } = useTranscriptSearch(m.segments);
  const [taskFilter, setTaskFilter] = React.useState("全部待办");
  const [active, setActive] = React.useState("");
  const [mobile, setMobile] = React.useState(false);
  const [confirm, setConfirm] = React.useState(false);
  const [renaming, setRenaming] = React.useState(false);
  const [excerpt, setExcerpt] = React.useState("");
  const [share, setShare] = React.useState<"idle" | "sending" | "sent" | "error">("idle");
  const lastSend = React.useRef<{ text: string; id: string }>();
  const [ai, setAi] = React.useState<string | null>();
  const { checked, toggleTask } = useMeetingTasks(m.huddleId);
  const transcript = React.useRef<HTMLDivElement>(null);
  const report = React.useMemo(() => meetingDigest(m.segments), [m.segments]);
  const completed = report.tasks.filter(checked).length;
  const tasks = report.tasks.filter((task) =>
    taskFilter === "全部待办" || checked(task) === (taskFilter === "已完成"),
  );
  const speakers = new Set(m.segments.map((s) => s.userId)).size;
  const coverage = m.participants.length + " 人参会 · " + speakers + " 人有定稿";
  const lines = React.useMemo(() => matched.map(quote).join("\n"), [matched]);
  const scrollToTop = () => {
    setActive("");
    if (transcript.current) transcript.current.scrollTop = 0;
  };
  const length = m.endedAt ? elapsed(Date.parse(m.endedAt) - Date.parse(m.startedAt)) : "会议中断";
  React.useEffect(() => {
    if (settling || !m.segments.length) return;
    const ac = new AbortController();
    const timeout = setTimeout(() => {
      ac.abort();
      setAi(null);
    }, 150000);
    void localMeetingSummary(m.segments, ac.signal)
      .catch(() => null)
      .then((t) => {
        clearTimeout(timeout);
        if (!ac.signal.aborted) setAi(t);
      });
    return () => {
      clearTimeout(timeout);
      ac.abort();
    };
  }, [m.segments, settling]);
  const cite = (s: MeetingSegment) => (
    <button
      className="wr-citation"
      aria-label={"定位原文 " + elapsed(s.startMs) + " · " + s.displayName}
      title={s.displayName + " · " + elapsed(s.startMs)}
      aria-pressed={active === segmentKey(s)}
      onClick={() => {
        setMobile(true);
        reset();
        setActive(segmentKey(s));
        requestAnimationFrame(() =>
          transcript.current?.querySelector("[data-active=true]")?.scrollIntoView?.({ block: "center" }),
        );
      }}
    >
      <span className="wr-source">{s.displayName}</span>
      {elapsed(s.startMs).slice(s.startMs >= 3600000 ? 0 : 3)}
      <ChevronRight size={12} />
    </button>
  );
  const summary = ai ?? report.highlights.map((r) => r.text).join(" ");
  // Snapshot at opt-in so late AI output can't silently replace a reviewed excerpt.
  function shareExcerpt() {
    const parts = [coverage, ai ? "本地 AI 摘要" : "发言摘录", summary];
    for (const [label, items] of [
      ["关键决策", report.decisions],
      ["待办事项", report.tasks],
      ["待确认", report.questions],
    ] as const) {
      if (items.length) parts.push(label, ...items.map((r) => "• " + r.text));
    }
    return parts.join("\n").slice(0, 9600);
  }
  const shareText = [
    "会议报告 · " + m.title,
    date(m.startedAt) + " · " + length,
    excerpt || "仅参会人可打开报告并查看逐字稿。",
  ].join("\n");
  async function send() {
    setShare("sending");
    if (lastSend.current?.text !== shareText) {
      lastSend.current = { id: crypto.randomUUID(), text: shareText };
    }
    const link = new URL("/workspace/messages", window.location.href);
    link.searchParams.set("room", m.roomId);
    link.searchParams.set("report", m.huddleId);
    try {
      await sendRoomMessage(token, m.roomId, {
        clientMessageId: lastSend.current.id,
        text: shareText,
        attachments: [
          {
            kind: "huddle_note",
            title: m.title + " · 会议报告",
            subtitle: "仅参会人可查看逐字稿",
            url: link.href,
          },
        ],
      });
      setShare("sent");
      setConfirm(false);
      shared(m.roomId);
    } catch {
      setShare("error");
    }
  }
  function download() {
    const source = (s: MeetingSegment) => " (" + s.displayName + " · " + elapsed(s.startMs) + ")";
    const content = [
      "# " + m.title + (settling ? "（草稿）" : ""),
      ...(settling ? ["最后的发言仍在同步，定稿后请重新导出。"] : []),
      date(m.startedAt) + " · " + length + " · " + m.participants.map((p) => p.displayName).join("、"),
      coverage + "。仅包含已授权且识别成功的发言。",
      ai ? "## 本地 AI 摘要" : "## 发言摘录",
      ...(ai ? [ai] : report.highlights.map((r) => "- " + r.text + source(r.source))),
      ...(!summary ? ["还没有可提取的重点。"] : []),
      "## 关键决策",
      ...report.decisions.map((r) => "- " + r.text + source(r.source)),
      ...(!report.decisions.length ? [noDecisions] : []),
      "## 待办事项",
      ...report.tasks.map(
        (r) =>
          "- [" + (checked(r) ? "x" : " ") + "] " +
          r.text + " · " + r.owner + " · " + r.due + source(r.source),
      ),
      ...(!report.tasks.length ? [noTasks] : []),
      "## 待确认",
      ...report.questions.map((r) => "- " + r.text + source(r.source)),
      ...(!report.questions.length ? ["未识别到待确认事项。"] : []),
      "## 逐字稿",
      ...m.segments.map(quote),
    ].join("\n\n");
    save(content, ".md", "text/markdown");
  }
  function saveTranscript() {
    const filtered = !!(speaker || term);
    const scope = filtered ? "筛选结果" : "逐字稿";
    const content = [
      m.title + " · " + scope + (settling ? "（草稿）" : ""),
      date(m.startedAt) + " · " + meetingCode(m.planId ?? m.huddleId),
      "包含 " + matched.length + " / " + m.segments.length + " 条定稿",
      ...(settling ? ["最后的发言仍在同步，定稿后请重新保存。"] : []),
      "",
      lines,
    ].join("\n");
    save("\uFEFF" + content, "-" + scope + ".txt", "text/plain");
  }
  function save(content: string, suffix: string, type: string) {
    const a = document.createElement("a");
    a.download = m.title.replace(/[\\/:*?"<>|]/g, "-") + (settling ? "-草稿" : "") + suffix;
    a.href = URL.createObjectURL(new Blob([content], { type: type + ";charset=utf-8" }));
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  return (
    <Modal title="会议报告" close={close} full>
      <div className="wx-report" data-testid="meeting-report" data-transcript={mobile}>
        <header className="wr-bar">
          <div className="wr-start">
            <button className="wr-btn wr-back" data-testid="report-back" onClick={close}>
              <ArrowLeft size={16} />
              返回
            </button>
            <span className="wr-crumb">
              <FileText size={16} />
              会议报告
            </span>
          </div>
          {!!m.segments.length && (
            <div className="wr-end">
              <span className="wr-access">
                <LockKeyhole size={14} />
                仅参会人可见
              </span>
              <button className="wr-btn" onClick={download}>
                <Download size={15} />
                {settling ? "导出草稿" : "导出"}
                <span className="wr-wide"> Markdown</span>
              </button>
              {!m.standalone && (
                <button
                  className="wr-btn wr-primary"
                  disabled={share === "sent"}
                  onClick={() => {
                    setShare("idle");
                    setExcerpt("");
                    setConfirm(true);
                  }}
                >
                  {share === "sent" ? (
                    <>
                      <Check size={15} />
                      已分享
                    </>
                  ) : (
                    <>
                      <Send size={15} />
                      分享<span className="wr-wide">报告</span>
                    </>
                  )}
                </button>
              )}
            </div>
          )}
        </header>
        {!!m.segments.length && (
          <div className="wr-tabs">
            <button aria-pressed={!mobile} onClick={() => setMobile(false)}>
              会议报告
            </button>
            <button aria-pressed={mobile} onClick={() => setMobile(true)}>
              逐字稿
            </button>
          </div>
        )}
        <div className="wr-body">
          <main className="wr-paper">
            <article>
              <div className="wr-title">
                <h1>{m.title}</h1>
                {rename && <RenameButton open={() => setRenaming(true)} />}
              </div>
              <div className="wr-meta">
                <span>
                  <CalendarDays size={15} />
                  {date(m.startedAt)}
                </span>
                <span>
                  <Clock size={15} />
                  {length}
                </span>
                <span>
                  <Hash size={15} aria-label="会议号" />
                  {meetingCode(m.planId ?? m.huddleId)}
                </span>
                <span className="wr-people">
                  <Users size={15} />
                  {coverage} · {m.participants.map((p) => p.displayName).join("、")}
                </span>
              </div>
              {!m.segments.length ? (
                <div className="wr-empty" role="status">
                  <FileText />
                  <h2>{settling ? "会议已结束，正在核对转录记录…" : "没有可整理的发言"}</h2>
                  <p>仅记录已同意转录、开麦且识别成功的发言。</p>
                  {settling && <p>可以先返回，稍后从历史会议查看报告。</p>}
                </div>
              ) : (
                <>
                  <section className="wr-summary" data-testid="report-summary">
                    <h2>
                      <Sparkles size={18} />
                      {ai ? "本地 AI 摘要" : "会议摘要"}
                      <small>
                        {settling
                          ? "正在同步最后的发言"
                          : ai === null
                            ? "发言摘录"
                            : ai
                              ? "请核对原文"
                              : "本地摘要生成中，先展示摘录"}
                      </small>
                    </h2>
                    {ai ? (
                      <p>{ai}</p>
                    ) : (
                      report.highlights.map((r) => (
                        <p key={r.key}>
                          {r.text} {cite(r.source)}
                        </p>
                      ))
                    )}
                    {!summary && <p>还没有可提取的重点。</p>}
                  </section>
                  <section>
                    <h2>
                      <Target size={18} /> 关键决策 <small>{report.decisions.length}</small>
                    </h2>
                    {report.decisions.map((r) => (
                      <div className="wr-point" key={r.key}>
                        {r.text} {cite(r.source)}
                      </div>
                    ))}
                    {!report.decisions.length && <p>{noDecisions}</p>}
                  </section>
                  <section>
                    <h2>
                      <ListChecks size={18} /> 待办事项 <small>{completed} / {report.tasks.length}</small>
                      {!!report.tasks.length && (
                        <>
                          <progress value={completed} max={report.tasks.length} aria-label="待办进度" />
                          <select className="wr-task-filter" aria-label="按待办状态筛选"
                            value={taskFilter} onChange={(e) => setTaskFilter(e.target.value)}>
                            {["全部待办", "未完成", "已完成"].map((label) => (
                              <option key={label}>{label}</option>
                            ))}
                          </select>
                        </>
                      )}
                    </h2>
                    {!report.tasks.length ? (
                      <p>{noTasks}</p>
                    ) : !tasks.length ? (
                      <p role="status">{taskFilter === "未完成" ? "全部待办已完成" : "还没有已完成的待办"}</p>
                    ) : (
                      <div className="wr-table">
                        <div className="wr-task wr-head">
                          <span>事项</span>
                          <span>负责人</span>
                          <span>期限</span>
                          <span>原文</span>
                        </div>
                        {tasks.map((r) => (
                          <div className="wr-task" key={r.key}>
                            <label className="wr-todo" data-done={checked(r)}>
                              <input
                                type="checkbox"
                                checked={checked(r)}
                                onChange={() => toggleTask(r)}
                              />
                              {r.text}
                            </label>
                            <span className="wr-owner">{r.owner}</span>
                            <span className="wr-due">{r.due}</span>
                            {cite(r.source)}
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                  {!!report.questions.length && (
                    <section>
                      <h2>待确认</h2>
                      {report.questions.map((r) => (
                        <div key={r.key} className="wr-point">
                          {r.text} {cite(r.source)}
                        </div>
                      ))}
                    </section>
                  )}
                  <footer>报告只包含已授权转录的发言。待办勾选会随报告导出，刷新页面后清除。</footer>
                </>
              )}
            </article>
          </main>
          {!!m.segments.length && (
            <aside className="wr-transcript" aria-label="逐字稿">
              <div className="wr-tools">
                <h2>
                  <MessageSquareText size={18} /> 逐字稿
                  <small aria-live="polite">
                    {(term || speaker) && "命中 " + matched.length + " / "}共 {m.segments.length} 条
                  </small>
                </h2>
                <div className="wr-input">
                  <Search size={16} />
                  <input
                    placeholder="搜索发言人或关键词"
                    aria-label="搜索逐字稿"
                    value={query}
                    onChange={(e) => {
                      setQuery(e.target.value);
                      scrollToTop();
                    }}
                  />
                  {query && (
                    <button aria-label="清除搜索" onClick={() => { setQuery(""); scrollToTop(); }}>
                      <X size={16} />
                    </button>
                  )}
                </div>
                <div className="wr-transcript-actions">
                  <SpeakerFilter segments={m.segments} speaker={speaker}
                    change={(id) => { setSpeaker(id); scrollToTop(); }} />
                  <CopyTranscript text={lines} label="复制当前逐字稿" />
                  <button onClick={saveTranscript} aria-label="保存当前逐字稿 TXT"
                    title="仅保存当前筛选结果" disabled={!matched.length}>
                    <Download size={14} /> TXT
                  </button>
                </div>
              </div>
              <div className="wr-scroll" ref={transcript}>
                {matched.map((s) => (
                  <div className="wr-quote" key={segmentKey(s)} data-active={active === segmentKey(s)}>
                    <span className="wr-initial">{initials(s.displayName)}</span>
                    <div>
                      <div className="wr-speaker">
                        <strong>{highlight(s.displayName, term)}</strong>
                        {s.userId === m.startedByUserId && <small>发起人</small>}
                        <time>{elapsed(s.startMs)}</time>
                      </div>
                      <p>{highlight(s.text, term)}</p>
                    </div>
                  </div>
                ))}
                {!matched.length && <div className="wr-empty">没有匹配的发言</div>}
              </div>
            </aside>
          )}
        </div>
        {rename && renaming && (
          <RenameMeeting title={m.title} save={rename} close={() => setRenaming(false)} />
        )}
        {confirm && !m.standalone && (
          <Modal title="分享到原会话" close={() => share !== "sending" && setConfirm(false)}>
            <div className="mp-copy">
              <p>所有会话成员都可阅读下方消息，包括未参会的人。默认仅发送报告链接。</p>
              <label className="wr-share-choice">
                <input
                  type="checkbox"
                  disabled={settling || !summary || share === "sending"}
                  checked={!!excerpt}
                  onChange={(e) => setExcerpt(e.target.checked ? shareExcerpt() : "")}
                />
                附上报告内容（可能包含发言原文）
              </label>
              {settling && <p>发言仍在同步，完成后可选择附上报告内容。</p>}
              <div className="wr-preview">{shareText}</div>
              {share === "error" && <p role="alert">发送失败，请重试。</p>}
            </div>
            <footer>
              <button
                className="mp-secondary"
                disabled={share === "sending"}
                onClick={() => setConfirm(false)}
              >
                取消
              </button>
              <button className="mp-primary" disabled={share === "sending"} onClick={() => void send()}>
                确认分享
              </button>
            </footer>
          </Modal>
        )}
      </div>
    </Modal>
  );
}
