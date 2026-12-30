import { useEffect, useState } from "react";
import { listChannels, listDirectRooms } from "@/lib/workspace-messaging/api";
import {
  listMeetingPlans,
  listMeetings,
  type HuddleSession,
  type MeetingPlan,
  type MeetingSummary,
} from "@/lib/workspace-messaging/meeting-api";
import { meetingCode } from "../meeting-code";

export type Entry = {
  id: string;
  code: string;
  roomId: string;
  roomName: string;
  title: string;
  start: Date;
} & ({ live: HuddleSession; plan?: never } | { plan: MeetingPlan; live?: never });

const pad = (n: number) => String(n).padStart(2, "0");
export const dateKey = (d: Date) => [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join("-");
export const clock = (d: Date) => pad(d.getHours()) + ":" + pad(d.getMinutes());
export const shortDate = (key: string) => Number(key.slice(5, 7)) + "月" + Number(key.slice(8)) + "日";
export const weekDay = (day: string) => "星期" + "日一二三四五六"[new Date(day).getUTCDay()];
export function offsetDate(day: string, n: number) {
  const d = new Date(day);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export function endLabel(plan: Pick<MeetingPlan, "startsAt" | "durationMinutes">) {
  const start = new Date(plan.startsAt);
  const end = new Date(+start + plan.durationMinutes * 60000);
  return (dateKey(start) !== dateKey(end) ? "次日 " : "") + clock(end);
}

// A session can become active between the agenda and presence requests.
export function scheduleEntries(active: HuddleSession[], plans: MeetingPlan[], legacyNames?: ReadonlyMap<string, string>) {
  const live = active.filter((h) => h.active && h.meeting);
  const consumed = new Set(live.map((h) => h.planId));
  const entries: Entry[] = live.map((h) => ({
    id: h.huddleId,
    code: meetingCode(h.planId ?? h.huddleId),
    roomId: h.roomId,
    roomName: h.roomName,
    title: h.title,
    start: new Date(h.startedAt),
    live: h,
  }));
  for (const plan of plans) {
    if (plan.huddleId || consumed.has(plan.planId)) continue;
    entries.push({
      id: plan.planId,
      code: meetingCode(plan.planId),
      roomId: plan.roomId,
      roomName: plan.standalone ? "个人日程" : legacyNames?.get(plan.roomId) ?? "关联会话",
      title: plan.title,
      start: new Date(plan.startsAt),
      plan,
    });
  }
  return entries.sort((a, b) => Number(!!b.live) - Number(!!a.live) || +a.start - +b.start);
}

interface Snapshot {
  plans: MeetingPlan[];
  legacyNames?: ReadonlyMap<string, string>;
  history: MeetingSummary[];
  plansFailed: boolean;
  historyFailed: boolean;
}

export function useSchedule(token: string, refreshKey: number, currentRoom: string | null) {
  const [snapshot, set] = useState<Snapshot>();
  const [revision, inc] = useState(0);
  const reload = () => inc((n) => n + 1);
  // Leaving a standalone meeting may remove the last room subscription
  // before its final update arrives. Re-fetch history on call transitions.
  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    const { signal } = controller;
    void Promise.allSettled([listMeetingPlans(token, signal), listMeetings(token, undefined, signal)]).then(
      ([plans, history]) => {
        if (signal.aborted) return;
        const items = plans.status === "fulfilled" ? plans.value : [];
        set({
          plans: items,
          history:
            history.status === "fulfilled" ? history.value.filter((m) => m.endedAt || m.interrupted) : [],
          plansFailed: plans.status === "rejected",
          historyFailed: history.status === "rejected",
        });
        // Only older appointments can notify a conversation. Resolve their
        // recipients independently so neither directory blocks the agenda.
        const rooms = new Set(items.filter((p) => !p.standalone && !p.huddleId).map((p) => p.roomId));
        if (!rooms.size) return;
        const names = new Map<string, string>();
        function publish() {
          if (signal.aborted || !names.size) return;
          const legacyNames = new Map(names);
          set((prev) => prev && { ...prev, legacyNames });
        }
        void listChannels(token, {}, signal).then(({ items }) => {
          for (const channel of items) {
            if (rooms.has(channel.roomId) && channel.isMember && !channel.archived) {
              names.set(channel.roomId, "#" + channel.name + "（" + channel.memberCount + " 人）");
            }
          }
          publish();
        }, () => undefined);
        void listDirectRooms(token, signal).then(({ items }) => {
          for (const { roomId, peer } of items) {
            if (rooms.has(roomId) && peer.displayName.trim()) names.set(roomId, peer.displayName);
          }
          publish();
        }, () => undefined);
      },
    );
    return () => controller.abort();
  }, [token, refreshKey, revision, currentRoom]);
  return { snapshot, reload };
}

export function searchKey(text: string) {
  const key = text.normalize("NFKC").toLowerCase().replace(/\s+/g, "");
  return /^\d+(?:[-‐‑–—]\d+)+$/.test(key) ? key.replace(/\D/g, "") : key;
}

export function matchesReport(item: MeetingSummary, term: string) {
  return (
    searchKey(item.title).includes(term) ||
    searchKey(meetingCode(item.planId ?? item.huddleId)).includes(term) ||
    item.participants.some((p) => searchKey(p.displayName).includes(term))
  );
}

export function matchesEntry(entry: Entry, term: string) {
  return (
    [entry.title, entry.roomName, entry.code, entry.plan?.note ?? ""].some((s) =>
      searchKey(s).includes(term),
    ) || !!entry.live?.participants.some((p) => searchKey(p.displayName).includes(term))
  );
}

// Reservation intervals are half-open. A meeting ending at midnight only
// occupies the previous date. Keep ongoing sessions on today's agenda.
export function agendaDays(entry: Entry, today: string) {
  const start = dateKey(entry.start);
  const last = entry.plan ? dateKey(new Date(+entry.start + entry.plan.durationMinutes * 60000 - 1)) : today;
  const days = [start];
  if (entry.plan) {
    for (let d = start; d < last; ) {
      d = offsetDate(d, 1);
      days.push(d);
    }
  } else if (start !== last) {
    days.push(last);
  }
  return days;
}

// Independent reservations occupy their owner's calendar. Older conversation
// bookings still conflict only within that conversation. The server has the final say.
export function planConflict(
  plans: MeetingPlan[],
  roomId: string | undefined,
  start: Date,
  duration: number,
  omit?: string,
) {
  let first: MeetingPlan | undefined;
  let available = +start;
  const relevant = plans
    .filter((item) => item.planId !== omit && !item.huddleId &&
      (roomId ? item.roomId === roomId : item.standalone))
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
  for (const item of relevant) {
    const from = Date.parse(item.startsAt);
    const to = from + item.durationMinutes * 60000;
    if (from >= available + duration * 60000) break;
    if (to <= available) continue;
    first ??= item;
    available = Math.ceil(to / 60000) * 60000;
  }
  return first ? { first, next: new Date(available) } : undefined;
}
