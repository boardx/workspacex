import { useEffect, useState } from "react";
import {
  listMeetingPlans,
  listMeetings,
  type HuddleSession,
  type MeetingPlan,
  type MeetingSummary,
} from "@/lib/workspace-messaging/meeting-api";
import { meetingCode } from "../meeting-code";

export type Room = { roomId: string; name: string };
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
export function endLabel(plan: MeetingPlan) {
  const start = new Date(plan.startsAt);
  const end = new Date(+start + plan.durationMinutes * 60000);
  return (dateKey(start) !== dateKey(end) ? "次日 " : "") + clock(end);
}

// A session can become active between the agenda and presence requests.
export function scheduleEntries(active: HuddleSession[], plans: MeetingPlan[], rooms: Room[]) {
  const names = new Map(rooms.map((r) => [r.roomId, r.name]));
  const live = active.filter((h) => h.active && h.meeting);
  const consumed = new Set(live.map((h) => h.planId));
  const entries: Entry[] = live.map((h) => ({
    id: h.huddleId,
    code: meetingCode(h.planId ?? h.huddleId),
    roomId: h.roomId,
    roomName: names.get(h.roomId) || h.roomName,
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
      roomName: names.get(plan.roomId) ?? "团队会话",
      title: plan.title,
      start: new Date(plan.startsAt),
      plan,
    });
  }
  return entries.sort((a, b) => Number(!!b.live) - Number(!!a.live) || +a.start - +b.start);
}

interface Snapshot {
  plans: MeetingPlan[];
  history: MeetingSummary[];
  plansFailed: boolean;
  historyFailed: boolean;
}

export function useSchedule(token: string, refreshKey: number) {
  const [snapshot, set] = useState<Snapshot>();
  const [revision, inc] = useState(0);
  const reload = () => inc((n) => n + 1);
  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    const { signal } = controller;
    void Promise.allSettled([listMeetingPlans(token, signal), listMeetings(token, undefined, signal)]).then(
      ([plans, history]) => {
        if (signal.aborted) return;
        set({
          plans: plans.status === "fulfilled" ? plans.value : [],
          history:
            history.status === "fulfilled" ? history.value.filter((m) => m.endedAt || m.interrupted) : [],
          plansFailed: plans.status === "rejected",
          historyFailed: history.status === "rejected",
        });
      },
    );
    return () => controller.abort();
  }, [token, refreshKey, revision]);
  return { snapshot, reload };
}
