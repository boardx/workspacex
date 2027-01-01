"use client";

import { useEffect, useState } from "react";
import {
  AudioLines,
  CalendarDays,
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  Ellipsis,
  FileText,
  History,
  LockKeyhole,
  RefreshCw,
  Search,
  Users,
  X,
} from "lucide-react";
import { EditionSwitch } from "@/components/shell/edition-switch";
import type { HuddleSession, MeetingPlan, MeetingSummary } from "@/lib/workspace-messaging/meeting-api";
import { initials, Modal } from "../common";
import { meetingCode } from "../meeting-code";
import type { Intent } from "../lobby";
import { ActionIcon } from "./artwork";
import { Calendar } from "./calendar";
import { CopyCode, CopyInvitation, Details, Join, Reservation } from "./dialogs";
import {
  agendaDays,
  clock,
  dateKey,
  endLabel,
  matchesEntry,
  matchesReport,
  offsetDate,
  searchKey,
  scheduleEntries,
  shortDate,
  useSchedule,
  weekDay,
  type Entry,
} from "./schedule";
import "./center.css";

interface Props {
  token: string;
  selfId: string;
  active: HuddleSession[];
  liveStatus: "loading" | "ready" | "failed";
  open: (intent: Intent) => void;
  report: (id: string) => void;
  currentRoom: string | null;
  resume: () => void;
  local: boolean;
  refreshRooms: () => void;
  refreshKey: number;
}

type Dialog = "join" | "schedule" | "reports" | { entryId: string; edit?: MeetingPlan };
const actions = [
  ["quick", "快速会议", "立即发起会议", 0],
  ["quick-v2", "快速会议 V2", "用数字人开会", 3],
  ["join", "加入会议", "输入会议号或链接", 1],
  ["schedule", "预约会议", "安排未来会议", 2],
] as const;

function ReportLink({
  item,
  report,
  context,
}: {
  item: MeetingSummary;
  report: Props["report"];
  context: "past" | "report" | "history";
}) {
  const start = new Date(item.startedAt);
  const minutes = item.endedAt ? Math.ceil((Date.parse(item.endedAt) - +start) / 60000) : null;
  return (
    <button
      className="mc-archive-item"
      data-testid={context + "-" + item.huddleId}
      onClick={() => report(item.huddleId)}
    >
      <span className="mc-file-icon">
        <FileText size={19} />
      </span>
      <span>
        <strong>{item.title}</strong>
        <small>
          {shortDate(dateKey(start))} {clock(start)} <i /> {minutes === null ? "已中断" : minutes + " 分钟"}
        </small>
      </span>
      <ChevronRight size={16} />
    </button>
  );
}

function AgendaEvent({
  entry,
  selfId,
  visit,
  details,
  resuming,
  showDate,
  now,
}: {
  entry: Entry;
  selfId: string;
  visit: () => void;
  details: () => void;
  resuming: boolean;
  showDate: boolean;
  now: Date;
}) {
  const { live, plan } = entry;
  const owner = plan?.createdByUserId === selfId;
  const minutes = Math.ceil((+entry.start - +now) / 60000);
  return (
    <article className="mc-event" data-live={!!live} data-testid={"event-" + entry.id}>
      <div className="mc-slot">
        {showDate && <small>{shortDate(dateKey(entry.start))}</small>}
        <b>{clock(entry.start)}</b>
        {plan && <small>{endLabel(plan)}</small>}
      </div>
      <div className="mc-event-box">
        <div className="mc-event-info">
          <div className="mc-event-title">
            <button title={entry.title} data-testid={"detail-" + entry.id} onClick={details}>
              {entry.title}
            </button>
            {plan && minutes <= 60 && +now < +entry.start + plan.durationMinutes * 60000 && (
              <span className="mc-on-air mc-upcoming" data-testid={"countdown-" + entry.id}>
                {minutes <= 0 ? "等待开始" : minutes + " 分钟后"}
              </span>
            )}
            {live && (
              <span className="mc-on-air">
                <AudioLines size={14} />
                进行中
              </span>
            )}
          </div>
          <div className="mc-event-code">
            <span>会议号</span> {entry.code}
            <CopyCode id={entry.id} code={entry.code} />
            {live && <CopyInvitation entry={entry} />}
          </div>
          <div className="mc-event-team">
            {live ? (
              <span className="mc-home-faces">
                {live.participants.slice(0, 4).map((p) => (
                  <span key={p.userId} title={p.displayName}>
                    {initials(p.displayName)}
                  </span>
                ))}
              </span>
            ) : (
              <Users size={15} />
            )}
            <span title={entry.roomName}>{entry.roomName}</span>
            {(live?.passwordRequired || plan?.passwordRequired) && (
              <LockKeyhole aria-label="需要入会密码" size={14} />
            )}
            {live && <span>{live.participants.length} 人参会</span>}
            {owner && <span>我发起</span>}
          </div>
        </div>
        <div className="mc-event-actions">
          <button
            className={live ? "mc-primary" : "mc-secondary"}
            data-testid={"enter-" + entry.id}
            onClick={visit}
          >
            {resuming ? "返回会议" : live ? "加入会议" : owner ? "开始会议" : "查看详情"}
          </button>
          {(live || owner) && (
            <button
              className="mc-iconbutton"
              title="会议详情"
              aria-label="会议详情"
              data-testid={"more-" + entry.id}
              onClick={details}
            >
              <Ellipsis size={19} />
            </button>
          )}
        </div>
      </div>
    </article>
  );
}

// The workspace shell keys by organization. Also clear drafts when signing out or changing user.
export function MeetingCenter(props: Props) {
  return <Center key={props.local || !props.token ? "local" : props.selfId} {...props} />;
}

function Center({
  token,
  selfId,
  active,
  liveStatus,
  open,
  report,
  currentRoom,
  resume,
  local,
  refreshRooms,
  refreshKey,
}: Props) {
  const [now, setNow] = useState<Date>();
  const [selection, setDay] = useState("");
  const [dialog, show] = useState<Dialog>();
  const [search, find] = useState(false);
  const [query, setQuery] = useState("");
  const [notice, notify] = useState("");
  const offline = local || !token;
  const { snapshot, reload } = useSchedule(offline ? "" : token, refreshKey, currentRoom);
  useEffect(() => {
    setNow(new Date());
    const timer = window.setInterval(() => setNow(new Date()), 15000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => notify(""), 2800);
    return () => window.clearTimeout(timer);
  }, [notice]);
  if (!now) return null;
  const today = dateKey(now);
  const day = selection || today;
  const entries = offline ? [] : scheduleEntries(active, snapshot?.plans ?? [], snapshot?.legacyNames);
  const history = snapshot?.history ?? [];
  const selected = typeof dialog === "object" ? entries.find((e) => e.id === dialog.entryId) : undefined;
  // Preserve the editor through a transient refresh failure. A successful
  // refresh that confirms cancellation still dismisses the stale form.
  const editing =
    typeof dialog === "object" && dialog.edit
      ? (selected?.plan ?? (snapshot?.plansFailed ? dialog.edit : undefined))
      : undefined;
  const term = searchKey(query);
  const marks = new Map<string, number>();
  const mark = (d: string) => marks.set(d, (marks.get(d) ?? 0) + 1);
  const visible = entries.filter((entry) => {
    const days = agendaDays(entry, today);
    days.forEach(mark);
    return term ? matchesEntry(entry, term) : days.includes(day);
  });
  const past = history.filter((m) => {
    const date = dateKey(new Date(m.startedAt));
    mark(date);
    return term ? matchesReport(m, term) : date === day;
  });
  const next = entries.find((entry) => entry.plan && +entry.start > +now && dateKey(entry.start) > day);
  const failed = snapshot?.plansFailed || snapshot?.historyFailed;
  const occupied = new Set(active.filter((a) => a.active).map((a) => a.roomId));
  const close = () => show(undefined);
  function changeDay(d: string) {
    setDay(d === today ? "" : d);
    find(false);
    setQuery("");
  }
  function refresh() {
    refreshRooms();
    reload();
  }
  function quickMeeting(avatarV2: boolean) {
    if (currentRoom) return resume();
    open(avatarV2 ? { roomId: "", name: "快速会议 V2", mode: "video", avatarV2: true }
      : { roomId: "", name: "快速会议", mode: "video" });
  }
  function visit(entry: Entry) {
    const { live, plan, roomId, title } = entry;
    if (live && roomId === currentRoom) {
      close();
      resume();
      return;
    }
    if (currentRoom) {
      close();
      notify("请先离开当前会议。");
      return;
    }
    if (live) {
      close();
      open({
        roomId,
        name: title,
        expectedId: live.huddleId,
        codeId: live.planId,
        roomName: live.roomName,
        passwordRequired: live.passwordRequired,
        ...(live.distributedVoice && { distributedVoice: true }),
        ...(live.avatarV2 && { avatarV2: true }),
        mode: live.mode === "audio" ? "audio" : "video",
        count: live.participants.length,
      });
    } else if (plan.createdByUserId !== selfId ||
      (!plan.standalone && !snapshot?.legacyNames?.has(roomId) && selected?.id !== entry.id)) {
      // A missing directory entry still has a link to the original conversation in Details.
      show({ entryId: entry.id });
    } else {
      close();
      if (!plan.standalone && occupied.has(roomId)) {
        notify("该会话正在通话中，请稍后再开始预约会议。");
        return;
      }
      open({
        roomId: plan.standalone ? "" : roomId, name: title, mode: "video",
        ...(!plan.standalone && { roomName: entry.roomName }),
        planId: plan.planId, passwordRequired: plan.passwordRequired,
      });
    }
  }

  return (
    <div className="mc-home" data-testid="meeting-home">
      <header className="mc-home-header">
        <h1>会议</h1>
        {currentRoom && (
          <button className="mc-primary" data-testid="resume-from-home" onClick={resume}>
            返回会议
          </button>
        )}
        {!offline && (
          <button
            className="mc-refresh"
            title="刷新会议"
            aria-label="刷新会议"
            data-testid="refresh-meetings"
            onClick={refresh}
          >
            <RefreshCw size={17} />
            <span>刷新</span>
          </button>
        )}
      </header>
      <div className="mc-home-scroll">
        <div className="mc-home-inner">
          <section aria-label="我的会议">
            <div className="mc-meeting-actions">
              {actions.map(([mode, label, subtitle, kind]) => (
                <button
                  key={mode}
                  className={"mc-service mc-svc" + kind}
                  data-testid={"open-" + mode}
                  disabled={offline || (mode === "quick-v2" && !!currentRoom)}
                  onClick={() => (mode === "quick" || mode === "quick-v2" ? quickMeeting(mode === "quick-v2") : show(mode))}
                >
                  <ActionIcon kind={kind} />
                  <span>
                    <strong>{mode === "quick" && currentRoom ? "返回会议" : label}</strong>
                    <small>{mode === "quick" && currentRoom ? "继续当前通话" : subtitle}</small>
                  </span>
                </button>
              ))}
            </div>
            <div className="mc-agenda-head">
              <h2>会议日程</h2>
              {search ? (
                <div className="mc-plan-search">
                  <Search size={16} />
                  <input
                    aria-label="搜索会议"
                    data-testid="plan-query"
                    autoFocus
                    value={query}
                    placeholder="主题、会议号、说明或参会人"
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") changeDay(day);
                    }}
                  />
                  <button data-testid="stop-query" aria-label="收起搜索" onClick={() => changeDay(day)}>
                    <X size={16} />
                  </button>
                </div>
              ) : (
                <>
                  <span className="mc-date-select">
                    {shortDate(day)}
                    <span>{weekDay(day)}</span>
                  </span>
                  <div className="mc-agenda-nav">
                    <button
                      data-testid="before"
                      aria-label="前一天"
                      className="mc-iconbutton"
                      onClick={() => changeDay(offsetDate(day, -1))}
                    >
                      <ChevronLeft size={16} />
                    </button>
                    <button data-testid="today" className="mc-today" onClick={() => changeDay(today)}>
                      今天
                    </button>
                    <button
                      data-testid="after"
                      aria-label="后一天"
                      className="mc-iconbutton"
                      onClick={() => changeDay(offsetDate(day, 1))}
                    >
                      <ChevronRight size={16} />
                    </button>
                  </div>
                  <button
                    data-testid="open-query"
                    className="mc-iconbutton"
                    aria-label="搜索会议"
                    disabled={offline}
                    onClick={() => find(true)}
                  >
                    <Search size={18} />
                  </button>
                </>
              )}
            </div>
            {failed && (
              <div className="mc-error" role="alert" data-testid="err-schedule">
                {snapshot.plansFailed && snapshot.historyFailed
                  ? "日程和报告"
                  : snapshot.plansFailed
                    ? "预约日程"
                    : "会议报告"}
                未能加载。
                <button className="mc-secondary" data-testid="retry" onClick={refresh}>
                  重新加载
                </button>
              </div>
            )}
            {offline ? (
              <div className="mc-blank" data-testid="cloud-required">
                <Users size={30} />
                登录云端账号后即可发起和加入会议。
                <EditionSwitch />
              </div>
            ) : !snapshot && !visible.length ? (
              <div className="mc-skeleton" data-testid="loading" role="status" aria-label="正在加载日程">
                <i />
                <i />
                <i />
              </div>
            ) : !visible.length && !past.length ? (
              !failed && (
                <div className="mc-blank" data-testid="empty">
                  <CalendarDays size={34} />
                  {term ? "没有匹配的会议" : "当天没有会议安排"}
                  {!term && next && (
                    <button
                      data-testid="next-plan"
                      className="mc-next"
                      onClick={() => changeDay(dateKey(next.start))}
                    >
                      下一场预约　{shortDate(dateKey(next.start))} {clock(next.start)}
                      <ChevronRight size={15} />
                    </button>
                  )}
                  {term ? (
                    <button className="mc-secondary" data-testid="clear-query" onClick={() => setQuery("")}>
                      清空搜索
                    </button>
                  ) : (
                    <button
                      className="mc-secondary"
                      data-testid="empty-schedule"
                      onClick={() => show("schedule")}
                    >
                      <CalendarPlus size={16} />
                      预约会议
                    </button>
                  )}
                </div>
              )
            ) : (
              <div data-testid="agenda">
                {visible.map((e) => (
                  <AgendaEvent
                    key={e.id}
                    entry={e}
                    selfId={selfId}
                    now={now}
                    showDate={!!term || dateKey(e.start) !== day}
                    visit={() => visit(e)}
                    details={() => show({ entryId: e.id })}
                    resuming={!!e.live && currentRoom === e.roomId}
                  />
                ))}
                {!!past.length && (
                  <div className="mc-earlier">
                    <h3>
                      <History size={16} />
                      已结束
                    </h3>
                    {past.map((item) => (
                      <ReportLink key={item.huddleId} item={item} context="past" report={report} />
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>
          <aside className="mc-right-col">
            <Calendar day={day} setDay={changeDay} now={now} marks={marks} />
            {!offline && (
              <section className="mc-recent">
                <header>
                  <h2>最近会议报告</h2>
                  {!!history.length && (
                    <button data-testid="all-reports" onClick={() => show("reports")}>
                      全部 <ChevronRight size={15} />
                    </button>
                  )}
                </header>
                {history.slice(0, 3).map((item) => (
                  <ReportLink key={item.huddleId} item={item} context="report" report={report} />
                ))}
                {!history.length && (
                  <div className="mc-empty-history">
                    {!snapshot
                      ? "正在加载…"
                      : snapshot.historyFailed
                        ? "报告暂时无法加载"
                        : "会议结束后，可在这里查看报告。"}
                  </div>
                )}
              </section>
            )}
          </aside>
        </div>
      </div>
      {notice && (
        <div role="status" className="mc-toast" data-testid="success">
          {notice}
        </div>
      )}
      {dialog === "join" && (
        <Join
          token={token}
          entries={entries}
          loading={liveStatus === "loading" || !snapshot}
          failed={liveStatus === "failed" || !!snapshot?.plansFailed}
          refresh={refresh}
          close={close}
          visit={visit}
        />
      )}
      {dialog === "reports" && <HistoryDialog history={history} close={close} report={report} />}
      {(dialog === "schedule" || editing) && (
        <Reservation
          token={token}
          day={day}
          plan={editing}
          roomName={selected?.roomName}
          plans={snapshot?.plans ?? []}
          close={close}
          saved={(p) => {
            close();
            changeDay(dateKey(new Date(p.startsAt)));
            reload();
            notify(editing ? "会议安排已更新" : "会议已预约，会议号 " + meetingCode(p.planId));
          }}
        />
      )}
      {typeof dialog === "object" && selected && !dialog.edit && (
        <Details
          entry={selected}
          selfId={selfId}
          token={token}
          close={close}
          visit={visit}
          edit={() => show({ entryId: selected.id, edit: selected.plan })}
          cancelled={() => {
            close();
            reload();
            notify("已取消预约");
          }}
        />
      )}
      {typeof dialog === "object" && !selected && !editing && (
        <Modal title="日程已变更" close={close}>
          <p className="mp-copy">这场会议已更新或不再可用，请刷新日程。</p>
          <footer>
            <button
              className="mc-primary"
              data-testid="refresh-stale"
              onClick={() => {
                close();
                refresh();
              }}
            >
              刷新日程
            </button>
          </footer>
        </Modal>
      )}
    </div>
  );
}

function HistoryDialog({
  history,
  close,
  report,
}: {
  history: MeetingSummary[];
  close: () => void;
  report: Props["report"];
}) {
  const [query, setQuery] = useState("");
  const term = searchKey(query);
  const results = history.filter((m) => !term || matchesReport(m, term));
  return (
    <Modal title="会议报告" close={close}>
      <div className="mc-fields">
        <input
          type="search"
          data-testid="history-query"
          value={query}
          aria-label="搜索会议报告"
          placeholder="搜索主题、会议号或参会人"
          onChange={(e) => setQuery(e.target.value)}
        />
        {!results.length && (
          <p role="status">
            没有匹配的会议报告　
            <button className="mc-next" data-testid="clear-history" onClick={() => setQuery("")}>
              清空搜索
            </button>
          </p>
        )}
      </div>
      <div className="mc-history-list">
        {results.map((item) => (
          <ReportLink
            key={item.huddleId}
            item={item}
            context="history"
            report={(id) => {
              close();
              report(id);
            }}
          />
        ))}
      </div>
    </Modal>
  );
}
