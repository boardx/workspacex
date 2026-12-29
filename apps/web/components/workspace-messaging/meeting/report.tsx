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
  Search,
  Send,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { sendRoomMessage } from "@/lib/workspace-messaging/api";
import {
  MEETING_FINALIZATION_MS,
  getMeeting,
  listMeetings,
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
  const [failed, setFailed] = React.useState(false);
  const [retry, setRetry] = React.useState(0);
  React.useEffect(() => {
    const ac = new AbortController();
    setFailed(false);
    void listMeetings(token, roomId, ac.signal)
      .then((all) => setItems(all.filter((h) => h.endedAt || h.interrupted)))
      .catch(() => {
        if (!ac.signal.aborted) setFailed(true);
      });
    return () => ac.abort();
  }, [token, roomId, retry]);
  return (
    <Modal title="历史会议" close={close}>
      <div className="mp-history">
        <p>本会话中你参加过的已结束会议</p>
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
        ) : (
          items.map((m) => (
            <button key={m.huddleId} className="mp-history-row" onClick={() => open(m.huddleId)}>
              <span className="mp-history-icon">
                <FileText size={18} />
              </span>
              <span>
                {m.title}
                <small>
                  {date(m.startedAt)} · {m.participants.length} 人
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
  close,
  shared,
}: {
  token: string;
  id: string;
  close: () => void;
  shared: (roomId: string) => void;
}) {
  const [detail, setDetail] = React.useState<MeetingDetail>();
  const [failed, setFailed] = React.useState(false);
  const [retry, setRetry] = React.useState(0);
  const [settling, setSettling] = React.useState(true);
  React.useEffect(() => {
    const ac = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      try {
        const m = await getMeeting(token, id, ac.signal);
        if (ac.signal.aborted) return;
        if (!m.endedAt && !m.interrupted) throw new Error();
        setFailed(false);
        setDetail((prev) => (prev?.segments.length === m.segments.length ? prev : m));
        const remaining = m.endedAt
          ? Date.parse(m.endedAt) + MEETING_FINALIZATION_MS + 500 - Date.now()
          : 0;
        setSettling(remaining > 0);
        if (remaining > 0) timer = setTimeout(() => void load(), Math.min(4000, remaining + 150));
      } catch {
        if (!ac.signal.aborted) setFailed(true);
      }
    }
    void load();
    return () => {
      ac.abort();
      clearTimeout(timer);
    };
  }, [id, token, retry]);
  if (!detail || failed)
    return (
      <Modal title="会议报告" close={close}>
        <div className="mp-empty" role="status">
          {failed ? (
            <>
              <p>请确认你已参加本次会议，且会议已结束。</p>
              <button
                className="mp-secondary"
                onClick={() => {
                  setFailed(false);
                  setRetry((n) => n + 1);
                }}
              >
                重新加载
              </button>
            </>
          ) : (
            "正在整理会议报告…"
          )}
        </div>
      </Modal>
    );
  return (
    <ReportContent detail={detail} token={token} close={close} shared={shared} settling={settling} />
  );
}

function ReportContent({
  detail: m,
  token,
  close,
  shared,
  settling,
}: {
  detail: MeetingDetail;
  token: string;
  close: () => void;
  shared: (roomId: string) => void;
  settling: boolean;
}) {
  const [query, setQuery] = React.useState("");
  const [active, setActive] = React.useState("");
  const [mobile, setMobile] = React.useState(false);
  const [confirm, setConfirm] = React.useState("");
  const [share, setShare] = React.useState<"idle" | "sending" | "sent" | "error">("idle");
  const [messageId] = React.useState(() => crypto.randomUUID());
  const [ai, setAi] = React.useState<string | null>();
  const [done, setDone] = React.useState<Set<string>>(() => new Set());
  const transcript = React.useRef<HTMLDivElement>(null);
  const report = React.useMemo(() => meetingDigest(m.segments), [m.segments]);
  const matched = m.segments.filter((s) =>
    (s.displayName + " " + s.text).toLowerCase().includes(query.toLowerCase().trim()),
  );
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
      aria-label={"定位原文 " + elapsed(s.startMs)}
      aria-pressed={active === segmentKey(s)}
      onClick={() => {
        setMobile(true);
        setQuery("");
        setActive(segmentKey(s));
        requestAnimationFrame(() =>
          transcript.current?.querySelector("[data-active=true]")?.scrollIntoView({ block: "center" }),
        );
      }}
    >
      {elapsed(s.startMs).slice(s.startMs >= 3600000 ? 0 : 3)}
      <ChevronRight size={12} />
    </button>
  );
  const quote = (s: MeetingSegment) => elapsed(s.startMs) + " " + s.displayName + "  " + s.text;
  const summary = ai ?? report.highlights.map((r) => r.text).join(" ");
  const shareText = [
    "会议报告 · " + m.title,
    date(m.startedAt) + " · " + length + " · " + m.participants.length + " 人",
    ai ? "本地 AI 摘要" : "发言摘录",
    summary,
    ...(
      [
        ["关键决策", report.decisions],
        ["待办事项", report.tasks],
        ["待确认", report.questions],
      ] as const
    ).flatMap(([label, items]) => (!items.length ? [] : [label, ...items.map((r) => "• " + r.text)])),
  ]
    .join("\n")
    .slice(0, 9600);
  async function send() {
    setShare("sending");
    const link = new URL("/workspace/messages", window.location.href);
    link.searchParams.set("room", m.roomId);
    link.searchParams.set("report", m.huddleId);
    try {
      await sendRoomMessage(token, m.roomId, {
        clientMessageId: messageId,
        text: confirm,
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
      setConfirm("");
      shared(m.roomId);
    } catch {
      setShare("error");
    }
  }
  function download() {
    const content = [
      "# " + m.title,
      date(m.startedAt) + " · " + length + " · " + m.participants.map((p) => p.displayName).join("、"),
      "## 会议摘要",
      summary,
      "## 关键决策",
      ...report.decisions.map((r) => "- " + r.text + " (" + elapsed(r.source.startMs) + ")"),
      "## 待办事项",
      ...report.tasks.map(
        (r) => "- [" + (done.has(r.text) ? "x" : " ") + "] " + r.text + " · " + r.owner + " · " + r.due,
      ),
      "## 待确认",
      ...report.questions.map((r) => "- " + r.text),
      "## 逐字稿",
      ...m.segments.map(quote),
    ].join("\n\n");
    const a = document.createElement("a");
    a.download = m.title.replace(/[\\/:*?"<>|]/g, "-") + ".md";
    a.href = URL.createObjectURL(new Blob([content], { type: "text/markdown;charset=utf-8" }));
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
              返回消息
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
                导出<span className="wr-wide"> Markdown</span>
              </button>
              <button
                className="wr-btn wr-primary"
                disabled={share === "sent" || !summary}
                onClick={() => setConfirm(shareText)}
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
              <h1>{m.title}</h1>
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
                  <Users size={15} />
                  {m.participants.length} 人 · {m.participants.map((p) => p.displayName).join("、")}
                </span>
              </div>
              {!m.segments.length ? (
                <div className="wr-empty" role="status">
                  <FileText />
                  <h2>{settling ? "正在等待最后的转录片段…" : "没有可整理的发言"}</h2>
                  <p>仅记录已同意转录、开麦且识别成功的发言。</p>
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
                        <p key={r.text}>
                          {r.text} {cite(r.source)}
                        </p>
                      ))
                    )}
                    {!summary && <p>还没有可提取的重点。</p>}
                  </section>
                  <section>
                    <h2>
                      关键决策 <small>{report.decisions.length}</small>
                    </h2>
                    {report.decisions.map((r) => (
                      <div className="wr-point" key={r.text}>
                        {r.text} {cite(r.source)}
                      </div>
                    ))}
                    {!report.decisions.length && <p>未识别到明确决策。</p>}
                  </section>
                  <section>
                    <h2>
                      待办事项 <small>{report.tasks.length}</small>
                    </h2>
                    {!report.tasks.length ? (
                      <p>未识别到明确待办。</p>
                    ) : (
                      <div className="wr-table">
                        <div className="wr-task wr-head">
                          <span>事项</span>
                          <span>负责人</span>
                          <span>期限</span>
                          <span>原文</span>
                        </div>
                        {report.tasks.map((r) => (
                          <div className="wr-task" key={r.text}>
                            <label className="wr-todo" data-done={done.has(r.text)}>
                              <input
                                type="checkbox"
                                checked={done.has(r.text)}
                                onChange={() =>
                                  setDone((prev) => {
                                    const next = new Set(prev);
                                    if (!next.delete(r.text)) next.add(r.text);
                                    return next;
                                  })
                                }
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
                        <div key={r.text} className="wr-point">
                          {r.text} {cite(r.source)}
                        </div>
                      ))}
                    </section>
                  )}
                  <footer>报告只包含已授权转录的发言。待办勾选仅用于本次导出，请结合原文核对。</footer>
                </>
              )}
            </article>
          </main>
          {!!m.segments.length && (
            <aside className="wr-transcript" aria-label="逐字稿">
              <div className="wr-tools">
                <h2>
                  逐字稿 <small>{matched.length} 条</small>
                </h2>
                <div className="wr-input">
                  <Search size={16} />
                  <input
                    placeholder="搜索发言人或关键词"
                    aria-label="搜索逐字稿"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                  {query && (
                    <button aria-label="清除搜索" onClick={() => setQuery("")}>
                      <X size={16} />
                    </button>
                  )}
                </div>
              </div>
              <div className="wr-scroll" ref={transcript}>
                {matched.map((s) => (
                  <div className="wr-quote" key={segmentKey(s)} data-active={active === segmentKey(s)}>
                    <span className="wr-initial">{initials(s.displayName)}</span>
                    <div>
                      <div className="wr-speaker">
                        <strong>{s.displayName}</strong>
                        <time>{elapsed(s.startMs)}</time>
                      </div>
                      <p>{s.text}</p>
                    </div>
                  </div>
                ))}
                {!matched.length && <div className="wr-empty">没有匹配的发言</div>}
              </div>
            </aside>
          )}
        </div>
        {confirm && (
          <Modal title="分享到原会话" close={() => share !== "sending" && setConfirm("")}>
            <div className="mp-copy">
              <p>会话所有成员都可阅读以下内容。逐字稿仍仅限参会人查看。</p>
              <div className="wr-preview">{confirm}</div>
              {share === "error" && <p role="alert">发送失败，请重试。</p>}
            </div>
            <footer>
              <button
                className="mp-secondary"
                disabled={share === "sending"}
                onClick={() => setConfirm("")}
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
