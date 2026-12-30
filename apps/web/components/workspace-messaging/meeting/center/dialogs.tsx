import { useState, type FormEvent } from "react";
import { CalendarDays, Check, Copy, Users } from "lucide-react";
import { ApiError } from "@/lib/api-client";
import {
  cancelMeetingPlan,
  createMeetingPlan,
  updateMeetingPlan,
  MEETING_PLAN_CONFLICT,
  MEETING_PLAN_PAST,
  type MeetingPlan,
  type MeetingPlanInput,
} from "@/lib/workspace-messaging/meeting-api";
import { Modal } from "../common";
import { planInvitation, resolveInvitation } from "./invitation";
import {
  clock,
  dateKey,
  endLabel,
  offsetDate,
  planConflict,
  searchKey,
  shortDate,
  weekDay,
  type Entry,
  type Room,
} from "./schedule";

type Close = { close: () => void };
type Choose = { rooms: Room[] };
type Visit = { visit: (entry: Entry) => void };

function message(error: unknown) {
  if (error instanceof ApiError) {
    switch (error.reasonCode) {
      case MEETING_PLAN_CONFLICT:
        return "此会话已有会议或预约冲突，请选择其他时间或刷新日程。";
      case MEETING_PLAN_PAST:
        return "请选择晚于当前时间的开始时间。";
      case "FORBIDDEN":
        return "仅预约发起人可执行此操作。";
      case "ROOM_NOT_FOUND":
        return "预约已失效或你没有会话权限，请刷新日程。";
    }
  }
  return "操作未完成，请刷新日程后重试。";
}

export function CopyCode({ code, id }: { code: string; id: string }) {
  const [result, setResult] = useState("");
  return (
    <button
      type="button"
      className="mc-copy-btn"
      aria-label="复制会议号"
      data-testid={"copy-" + id}
      title="复制会议号"
      onBlur={() => setResult("")}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(code);
          setResult("已复制");
        } catch {
          setResult("请手动复制");
        }
      }}
    >
      {result === "已复制" ? <Check size={15} /> : <Copy size={15} />}
      {result && <span role="status">{result}</span>}
    </button>
  );
}

function RoomSelect({
  rooms,
  id,
  value,
  change,
  locked,
}: Choose & { id: string; value: string; change: (id: string) => void; locked?: boolean }) {
  const [filter, setFilter] = useState("");
  const canFilter = !locked && rooms.length > 5;
  const term = canFilter ? searchKey(filter) : "";
  const matches = term ? rooms.filter((r) => searchKey(r.name).includes(term)) : rooms;
  return (
    <>
      {canFilter && (
        <input
          type="search"
          aria-label="筛选团队会话"
          placeholder="搜索频道或私聊"
          data-testid={id + "-filter"}
          value={filter}
          onChange={(e) => {
            const next = e.target.value;
            setFilter(next);
            const selected = rooms.find((r) => r.roomId === value);
            if (value && (!selected || !searchKey(selected.name).includes(searchKey(next)))) {
              change("");
            }
          }}
        />
      )}
      <label>
        团队会话
        <select
          required
          data-testid={id}
          value={value}
          onChange={(e) => change(e.target.value)}
          disabled={locked}
        >
          <option value="">{term && !matches.length ? "未找到匹配的会话" : "选择频道或私聊"}</option>
          {matches.map((r) => (
            <option key={r.roomId} value={r.roomId}>
              {r.name}
            </option>
          ))}
          {locked && !rooms.some((r) => r.roomId === value) && <option value={value}>原预约会话</option>}
        </select>
        {!rooms.length && !locked && <small>还没有可用的会话，请先在消息中加入频道或创建私聊。</small>}
      </label>
    </>
  );
}
function Cancel({ close }: Close) {
  return (
    <button type="button" data-testid="cancel-dialog" className="mc-secondary" onClick={close}>
      取消
    </button>
  );
}

export function Quick({
  rooms,
  close,
  open,
  occupied,
  entries,
  visit,
}: Choose &
  Close &
  Visit & { open: (r: Room, mode: "audio" | "video") => void; occupied: Set<string>; entries: Entry[] }) {
  const [mode, setMode] = useState<"audio" | "video">("video");
  const [roomId, choose] = useState("");
  const room = rooms.find((r) => r.roomId === roomId);
  const busy = occupied.has(roomId);
  const existing = entries.find((e) => e.roomId === roomId && e.live);
  return (
    <Modal title="快速会议" close={close}>
      <div className="mc-fields">
        <RoomSelect rooms={rooms} id="quick-room" value={roomId} change={choose} />
        {existing ? (
          <p role="status" className="mc-hint">
            该会话正在进行「{existing.title}」，可先预览再加入。
          </p>
        ) : busy ? (
          <p role="alert">该会话正在通话中。请从消息中加入，或选择其他会话。</p>
        ) : (
          <>
            <div className="mc-mode" role="group" aria-label="会议形式">
              {(["video", "audio"] as const).map((kind) => (
                <button
                  key={kind}
                  data-testid={"quick-" + kind}
                  aria-pressed={mode === kind}
                  onClick={() => setMode(kind)}
                >
                  {kind === "video" ? "视频会议" : "语音会议"}
                </button>
              ))}
            </div>
            <p className="mc-hint">
              <Users size={16} /> 下一步仅预览设备。正式发起会议时，将通知所选会话的其他成员。
            </p>
          </>
        )}
      </div>
      <footer>
        <Cancel close={close} />
        {existing ? (
          <button data-testid="quick-existing" className="mc-primary" onClick={() => visit(existing)}>
            预览并加入
          </button>
        ) : (
          <button
            data-testid="quick-next"
            className="mc-primary"
            disabled={!room || busy}
            onClick={() => {
              if (room) open(room, mode);
            }}
          >
            下一步
          </button>
        )}
      </footer>
    </Modal>
  );
}

export function Join({
  entries,
  close,
  visit,
  loading,
  failed,
  refresh,
}: Close & Visit & { entries: Entry[]; loading: boolean; failed: boolean; refresh: () => void }) {
  const [code, set] = useState("");
  const [error, fail] = useState("");
  function next(e: FormEvent) {
    e.preventDefault();
    if (loading || failed) return;
    const result = resolveInvitation(code, entries, window.location.origin);
    if ("error" in result) return fail(result.error);
    visit(result.entry);
  }
  return (
    <Modal title="加入会议" close={close}>
      <form id="mc-join" className="mc-fields" onSubmit={next}>
        <label>
          会议号或邀请
          <textarea
            data-testid="join-id"
            autoComplete="off"
            rows={2}
            placeholder="输入 9 位会议号，或粘贴会议链接、完整邀请"
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }
            }}
            value={code}
            onChange={(e) => {
              set(e.target.value);
              fail("");
            }}
            aria-invalid={!!error}
          />
        </label>
        <p className="mc-hint">仅可加入当前团队内你有权限访问的会议。</p>
        {loading ? (
          <p role="status">正在加载日程…</p>
        ) : (
          failed && (
            <p role="alert">
              日程暂不可用。
              <button type="button" className="mc-secondary" onClick={refresh}>
                重新加载
              </button>
            </p>
          )
        )}
        {error && <p role="alert">{error}</p>}
      </form>
      <footer>
        <Cancel close={close} />
        <button
          data-testid="join-next"
          disabled={loading || failed}
          type="submit"
          form="mc-join"
          className="mc-primary"
        >
          下一步
        </button>
      </footer>
    </Modal>
  );
}

function suggestedTime(day: string) {
  const now = new Date();
  if (day > dateKey(now)) return new Date(day + "T10:00");
  const halfHour = 30 * 60_000;
  return new Date(Math.ceil((+now + 15 * 60_000) / halfHour) * halfHour);
}

export function Reservation({
  token,
  rooms,
  close,
  plan,
  plans,
  day,
  saved,
}: Choose &
  Close & {
    token: string;
    plan?: MeetingPlan;
    plans: MeetingPlan[];
    day: string;
    saved: (plan: MeetingPlan) => void;
  }) {
  const [start] = useState(() => (plan ? new Date(plan.startsAt) : suggestedTime(day)));
  const [roomId, choose] = useState(plan?.roomId ?? "");
  const [title, setTitle] = useState(plan?.title ?? "");
  const [date, setDate] = useState(dateKey(start));
  const [time, setTime] = useState(clock(start));
  const [duration, setDuration] = useState(plan?.durationMinutes ?? 30);
  const [note, setNote] = useState(plan?.note ?? "");
  const [error, fail] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirming, ask] = useState(false);
  const proposed = new Date(date + "T" + time);
  const valid = Number.isFinite(+proposed) && dateKey(proposed) === date && clock(proposed) === time;
  const durations = [...new Set([15, 30, 45, 60, 90, 120, 180, duration])].sort((a, b) => a - b);
  const today = dateKey(new Date());
  const conflict =
    valid && roomId && +proposed > Date.now()
      ? planConflict(plans, roomId, proposed, duration, plan?.planId)
      : undefined;
  const dirty =
    title !== (plan?.title ?? "") ||
    roomId !== (plan?.roomId ?? "") ||
    note !== (plan?.note ?? "") ||
    duration !== (plan?.durationMinutes ?? 30) ||
    date !== dateKey(start) ||
    time !== clock(start);
  function changeStart(next: Date) {
    setDate(dateKey(next));
    setTime(clock(next));
    fail("");
  }
  function dismiss() {
    if (busy) return;
    if (dirty) ask(true);
    else close();
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!title.trim()) return fail("请填写会议主题。");
    if (!plan && !rooms.some((r) => r.roomId === roomId)) return fail("请选择一个可用的团队会话。");
    if (!valid || +proposed <= Date.now()) return fail("请选择晚于当前时间的有效开始时间。");
    const input: MeetingPlanInput = {
      roomId,
      title: title.trim(),
      startsAt: proposed.toISOString(),
      durationMinutes: duration,
      note: note.trim(),
    };
    setBusy(true);
    fail("");
    try {
      saved(await (plan ? updateMeetingPlan(token, plan.planId, input) : createMeetingPlan(token, input)));
    } catch (reason) {
      fail(message(reason));
      setBusy(false);
    }
  }
  if (confirming) {
    return (
      <Modal title="放弃未保存的修改？" close={() => ask(false)}>
        <p className="mp-copy">关闭后，本次填写的会议安排将丢失。</p>
        <footer>
          <button className="mc-secondary" data-testid="keep-draft" onClick={() => ask(false)}>
            继续编辑
          </button>
          <button className="mp-danger" data-testid="discard-draft" onClick={close}>
            放弃修改
          </button>
        </footer>
      </Modal>
    );
  }
  return (
    <Modal title={plan ? "编辑会议" : "预约会议"} close={dismiss}>
      <form
        id="mc-schedule"
        data-testid="schedule-form"
        onSubmit={submit}
        noValidate
        onChange={() => fail("")}
      >
        <fieldset className="mc-fields" disabled={busy}>
          <label>
            会议主题
            <input
              data-testid="schedule-title"
              required
              value={title}
              maxLength={160}
              placeholder="输入会议主题"
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          <RoomSelect rooms={rooms} value={roomId} change={choose} locked={!!plan} id="schedule-room" />
          <div className="mc-date-shortcuts">
            <button
              type="button"
              className="mc-next"
              data-testid="schedule-today"
              onClick={() => changeStart(suggestedTime(today))}
            >
              最近可选时间
            </button>
            <button
              type="button"
              className="mc-next"
              data-testid="schedule-tomorrow"
              onClick={() => {
                setDate(offsetDate(today, 1));
                fail("");
              }}
            >
              明天
            </button>
          </div>
          <div className="mc-times">
            <label>
              会议日期
              <input
                required
                data-testid="schedule-date"
                type="date"
                min={today}
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </label>
            <label>
              开始时间
              <input
                required
                data-testid="schedule-time"
                type="time"
                value={time}
                onChange={(e) => setTime(e.target.value)}
              />
            </label>
            <label>
              时长
              <select
                data-testid="schedule-duration"
                value={duration}
                onChange={(e) => setDuration(Number(e.target.value))}
              >
                {durations.map((n) => (
                  <option key={n} value={n}>
                    {n % 60 === 0 ? n / 60 + " 小时" : n + " 分钟"}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <small>
            本地时间（{Intl.DateTimeFormat().resolvedOptions().timeZone}）
            {valid &&
              " · 预计 " +
                endLabel({ startsAt: proposed.toISOString(), durationMinutes: duration }) +
                " 结束"}
          </small>
          {conflict && (
            <p role="status" className="mc-hint" data-testid="schedule-conflict">
              与「{conflict.first.title}」时间冲突。　
              <button
                type="button"
                className="mc-next"
                data-testid="next-free"
                onClick={() => changeStart(conflict.next)}
              >
                改到 {shortDate(dateKey(conflict.next))} {clock(conflict.next)}
              </button>
            </p>
          )}
          <label>
            会议说明
            <textarea
              data-testid="schedule-note"
              value={note}
              rows={2}
              maxLength={500}
              placeholder="选填，补充会议议程或准备事项"
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          <p className="mc-hint">所选会话的成员均可查看预约。发起人开始会议后，系统将通知其他成员。</p>
          {error && <p role="alert">{error}</p>}
        </fieldset>
      </form>
      <footer>
        <Cancel close={dismiss} />
        <button
          className="mc-primary"
          data-testid="schedule-save"
          type="submit"
          form="mc-schedule"
          disabled={busy || (!plan && !rooms.length)}
        >
          {busy ? "保存中…" : plan ? "保存修改" : "预约会议"}
        </button>
      </footer>
    </Modal>
  );
}

function CopyInvitation({ entry }: { entry: Entry }) {
  const [result, setResult] = useState("");
  const text = planInvitation(entry);
  return (
    <div>
      <button
        type="button"
        className="mc-next"
        data-testid="copy-invite"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text);
            setResult("邀请已复制");
          } catch {
            setResult("请手动复制邀请");
          }
        }}
      >
        复制会议邀请 <Copy size={14} />
      </button>
      {result && <p role="status">{result}</p>}
      {result === "请手动复制邀请" && (
        <textarea aria-label="会议邀请" value={text} rows={4} readOnly onFocus={(e) => e.target.select()} />
      )}
    </div>
  );
}

export function Details({
  entry,
  token,
  selfId,
  visit,
  edit,
  cancelled,
  close,
}: Close &
  Visit & {
    entry: Entry;
    token: string;
    selfId: string;
    edit: () => void;
    cancelled: () => void;
  }) {
  const [confirm, ask] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState("");
  const { plan, live } = entry;
  const owner = plan?.createdByUserId === selfId;
  async function cancel() {
    if (!plan || !owner || busy) return;
    setBusy(true);
    try {
      await cancelMeetingPlan(token, plan.planId);
      cancelled();
    } catch (reason) {
      fail(message(reason));
      setBusy(false);
    }
  }
  const when = dateKey(entry.start);
  return (
    <Modal
      title={confirm ? "取消预约？" : "会议详情"}
      close={() => {
        if (!busy) close();
      }}
    >
      <div className="mc-fields">
        <strong>{entry.title}</strong>
        <p>
          <CalendarDays size={16} /> {shortDate(when)}　{weekDay(when)}　{clock(entry.start)}{" "}
          {plan && "– " + endLabel(plan)}
        </p>
        <p>
          <Users size={16} /> {entry.roomName}
        </p>
        {confirm ? (
          <p>该会话的所有成员都将从日程中移除此预约。此操作无法撤销。</p>
        ) : (
          <>
            <p>
              会议号　{entry.code} <CopyCode code={entry.code} id="detail" />
            </p>
            {live && <p>参会人　{live.participants.map((p) => p.displayName).join("、")}</p>}
            {plan && <CopyInvitation entry={entry} />}
            {plan?.note && <p className="mc-hint">{plan.note}</p>}
            {plan && (
              <p>{owner ? "开始会议后会通知该会话的其他成员。" : "会议尚未开始，请等待发起人开会。"}</p>
            )}
          </>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
      <footer>
        {confirm ? (
          <>
            <button
              className="mc-secondary"
              data-testid="no-cancel"
              disabled={busy}
              onClick={() => {
                ask(false);
                fail("");
              }}
            >
              返回
            </button>
            <button
              className="mp-danger"
              data-testid="yes-cancel"
              disabled={busy}
              onClick={() => void cancel()}
            >
              确认取消预约
            </button>
          </>
        ) : (
          <>
            {owner && (
              <>
                <button className="mc-cancel-plan" data-testid="delete-event" onClick={() => ask(true)}>
                  取消预约
                </button>
                <button className="mc-secondary" data-testid="edit-event" onClick={edit}>
                  编辑
                </button>
              </>
            )}
            {live || owner ? (
              <button className="mc-primary" data-testid="detail-join" onClick={() => visit(entry)}>
                {live ? "加入会议" : "开始会议"}
              </button>
            ) : (
              <button className="mc-secondary" data-testid="detail-close" onClick={close}>
                知道了
              </button>
            )}
          </>
        )}
      </footer>
    </Modal>
  );
}
