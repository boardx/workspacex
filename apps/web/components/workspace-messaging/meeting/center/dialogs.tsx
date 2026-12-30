import { useEffect, useRef, useState, type FormEvent } from "react";
import { CalendarDays, Check, Copy, Users } from "lucide-react";
import { ApiError } from "@/lib/api-client";
import {
  cancelMeetingPlan,
  createMeetingPlan,
  previewInstantMeeting,
  resolveInstantMeeting,
  updateMeetingPlan,
  MEETING_PLAN_CONFLICT,
  MEETING_PLAN_PAST,
  type MeetingPlan,
  type MeetingPlanInput,
} from "@/lib/workspace-messaging/meeting-api";
import { Modal } from "../common";
import { meetingCode } from "../meeting-code";
import { isMeetingPreview, liveInvitation } from "../meeting-link";
import { useMeetingPassword } from "../meeting-password";
import { ambiguous, planInvitation, resolveInvitation, unavailable } from "./invitation";
import {
  clock,
  dateKey,
  endLabel,
  offsetDate,
  planConflict,
  scheduleEntries,
  shortDate,
  weekDay,
  type Entry,
} from "./schedule";

type Close = { close: () => void };
type Visit = { visit: (entry: Entry) => void };

function message(error: unknown) {
  if (error instanceof ApiError) {
    switch (error.reasonCode) {
      case MEETING_PLAN_CONFLICT:
        return "预约冲突，请选择其他时间或刷新日程。";
      case MEETING_PLAN_PAST:
        return "请选择晚于当前时间的开始时间。";
      case "FORBIDDEN":
        return "仅预约发起人可执行此操作。";
      case "ROOM_NOT_FOUND":
        return "预约已失效或不可访问，请刷新日程。";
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
          await navigator.clipboard.writeText(code.replaceAll(" ", ""));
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

function Cancel({ close }: Close) {
  return (
    <button type="button" data-testid="cancel-dialog" className="mc-secondary" onClick={close}>
      取消
    </button>
  );
}

export function Join({
  token,
  entries,
  close,
  visit,
  loading,
  failed,
  refresh,
}: Close & Visit & { token: string; entries: Entry[]; loading: boolean; failed: boolean; refresh: () => void }) {
  const [code, set] = useState("");
  const [error, fail] = useState("");
  const [checking, setChecking] = useState(false);
  const pending = useRef<AbortController>();
  useEffect(() => () => pending.current?.abort(), []);
  const result = resolveInvitation(code, entries, window.location.origin);
  // A signed-in recipient may have the full link before the meeting is in their agenda.
  const blocked = checking || ((loading || failed) && "error" in result && !code.trim());
  async function next(e: FormEvent) {
    e.preventDefault();
    if (blocked) return;
    if ("error" in result) return fail(result.error);
    if ("entry" in result) return visit(result.entry);
    const request = new AbortController();
    pending.current = request;
    setChecking(true);
    fail("");
    try {
      const meeting = "previewId" in result
        ? await previewInstantMeeting(token, result.previewId, request.signal)
        : await resolveInstantMeeting(token, result.digits, request.signal);
      if (request.signal.aborted) return;
      if (!isMeetingPreview(meeting) || ("previewId" in result && meeting.huddleId !== result.previewId)) {
        return fail(unavailable);
      }
      if (result.digits && meetingCode(meeting.planId ?? meeting.huddleId).replaceAll(" ", "") !== result.digits) {
        return fail("previewId" in result ? "邀请中的会议号与链接不一致。" : unavailable);
      }
      if ("local" in result && result.local) {
        const local = result.local;
        if (local.live) {
          // Only a room on this user's agenda may supply chat access.
          return local.live.huddleId === meeting.huddleId ? visit(local) : fail(ambiguous);
        }
        if (local.plan.planId !== meeting.planId) return fail(ambiguous);
      }
      const [entry] = scheduleEntries([meeting], []);
      if (entry) visit(entry);
      else fail(unavailable);
    } catch (reason) {
      if (request.signal.aborted) return;
      if (reason instanceof ApiError && reason.status === 404 && "local" in result && result.local?.plan) {
        // A reservation on the local agenda need not have started yet.
        visit(result.local);
      } else if (reason instanceof ApiError && reason.status === 409) fail(ambiguous);
      else if (reason instanceof ApiError && reason.status === 429) fail("查找次数过多，请稍后再试或使用邀请链接。");
      else if (reason instanceof ApiError && reason.status === 401) fail("登录已失效，请重新登录后再加入会议。");
      else if (reason instanceof TypeError || (reason instanceof ApiError && reason.status >= 500)) {
        fail("暂时无法连接会议服务，请重试。");
      } else fail(unavailable);
    } finally {
      if (!request.signal.aborted) setChecking(false);
    }
  }
  return (
    <Modal title="加入会议" close={close}>
      <form id="mc-join" className="mc-fields" onSubmit={next}>
        <label>
          会议号或邀请
          <textarea
            data-testid="join-id"
            disabled={checking}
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
        <p className="mc-hint">输入 9 位会议号或粘贴邀请，预览后确认加入。</p>
        {!error && !("previewId" in result) && (loading ? (
          <p role="status">正在加载日程…</p>
        ) : (
          failed && (
            <p role="alert">
              日程暂不可用。进行中的会议仍可凭会议号或链接加入。
              <button type="button" className="mc-secondary" onClick={refresh}>
                重新加载
              </button>
            </p>
          )
        ))}
        {error && <p role="alert">{error}</p>}
      </form>
      <footer>
        <Cancel close={close} />
        <button
          data-testid="join-next"
          disabled={blocked}
          type="submit"
          form="mc-join"
          className="mc-primary"
        >
          {checking ? "正在确认…" : "下一步"}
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

function ConversationLink({ roomId }: { roomId: string }) {
  return (
    <a className="mc-conversation" href={"/workspace/messages?room=" + encodeURIComponent(roomId)}
      target="_blank" rel="noopener noreferrer">
      查看原会话
    </a>
  );
}

export function Reservation({
  token,
  close,
  plan,
  roomName,
  plans,
  day,
  saved,
}: Close & {
    token: string;
    plan?: MeetingPlan;
    roomName?: string;
    plans: MeetingPlan[];
    day: string;
    saved: (plan: MeetingPlan) => void;
  }) {
  const [start] = useState(() => (plan ? new Date(plan.startsAt) : suggestedTime(day)));
  const roomId = plan && !plan.standalone ? plan.roomId : undefined;
  const password = useMeetingPassword(plan ? "edit" : "create", plan?.passwordRequired);
  const [title, setTitle] = useState(plan?.title);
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
  const defaultTitle = "预约会议 " + date + " " + time;
  const conflict =
    valid && +proposed > Date.now()
      ? planConflict(plans, roomId, proposed, duration, plan?.planId)
      : undefined;
  const dirty =
    title !== plan?.title || password.dirty ||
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
    if (dirty) {
      password.clearDraft();
      ask(true);
    } else close();
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const secret = password.read();
    if (secret === false) return;
    if (!valid || +proposed <= Date.now()) return fail("请选择晚于当前时间的有效开始时间。");
    const input: MeetingPlanInput = {
      ...(roomId && { roomId }),
      ...(secret !== undefined && { password: secret }),
      title: title?.trim() || defaultTitle,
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
              value={title ?? defaultTitle}
              maxLength={160}
              placeholder={defaultTitle}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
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
          {password.render(busy)}
          <p className="mc-hint">
            {roomId ? (
              <>会议开始后会通知「{roomName ?? "关联会话"}」的其他成员。<ConversationLink roomId={roomId} /></>
            ) : "预约仅保存在你的日程。可复制邀请，会议开始后参会人即可加入。"}
          </p>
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
          disabled={busy || password.blocked}
        >
          {busy ? "保存中…" : plan ? "保存修改" : "预约会议"}
        </button>
      </footer>
    </Modal>
  );
}

export function CopyInvitation({ entry }: { entry: Entry }) {
  const [result, setResult] = useState("");
  const isLink = !!entry.live;
  const text = entry.live ? liveInvitation(entry.live) : planInvitation(entry);
  return (
    <div>
      <button
        type="button"
        className="mc-next"
        data-testid={isLink ? "copy-link-" + entry.id : "copy-invite"}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text);
            setResult("邀请已复制");
          } catch {
            setResult("请手动复制邀请");
          }
        }}
      >
        {isLink ? "复制邀请链接" : "复制会议邀请"} <Copy size={14} />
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
          {plan && !plan.standalone && <ConversationLink roomId={entry.roomId} />}
        </p>
        {confirm ? (
          <p>{plan?.standalone ? "此预约将从个人日程中移除，原邀请随即失效。" : "该会话的所有成员都将从日程中移除此预约。"}此操作无法撤销。</p>
        ) : (
          <>
            <p>
              会议号　{entry.code} <CopyCode code={entry.code} id="detail" />
            </p>
            <CopyInvitation entry={entry} />
            {(plan?.passwordRequired || live?.passwordRequired) && (
              <p>已设置入会密码。{owner ? "请单独告知参会人。" : "可向主持人索取。"}</p>
            )}
            {live && <p>参会人　{live.participants.map((p) => p.displayName).join("、")}</p>}
            {plan?.note && <p className="mc-hint">{plan.note}</p>}
            {plan && !plan.standalone && (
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
