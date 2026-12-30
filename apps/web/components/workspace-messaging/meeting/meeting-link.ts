import type { HuddleSession } from "@/lib/workspace-messaging/meeting-api";

// The compact link binds the exact live session, even if its nine-digit number
// is reused. A linked invitation also identifies a meeting outside the sender’s organization.
function encode(id: string) {
  const bytes = id.replaceAll("-", "").match(/../g) ?? [];
  return btoa(String.fromCharCode(...bytes.map((b) => Number.parseInt(b, 16))))
    .replaceAll("/", "_").replaceAll("+", "-").replace(/=+$/, "");
}

export function readTicket(ticket: string) {
  if (!/^c?[A-Za-z0-9_-]{22}$/.test(ticket)) return null;
  const compact = ticket.slice(-22);
  const bytes = atob(compact.replaceAll("_", "/").replaceAll("-", "+") + "==");
  const hex = Array.from(bytes, (s) => s.charCodeAt(0).toString(16).padStart(2, "0")).join("");
  const id = hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
  if (encode(id) !== compact) return null;
  return { id, standalone: ticket.length === 22 };
}

export function meetingLink(huddleId: string, standalone = false): string {
  const ticket = (standalone ? "" : "c") + encode(huddleId);
  return new URL("/m/" + ticket, window.location.origin).href;
}

export const meetingAccess = "凭会议号或链接即可加入，无需登录";
export const protectedMeetingAccess = "无需登录，入会密码请向主持人索取";
export const isMeetingId = (value: string) => /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);

// Projected guests in a planned call have no room, but the meeting number
// still comes from the plan. Preserve the linked ticket when they re-invite.
export function liveInvitation(session: Pick<HuddleSession, "huddleId" | "standalone" | "planId">) {
  return meetingLink(session.huddleId, !!session.standalone && (!session.planId || session.planId === session.huddleId));
}

export function isMeetingPreview(session: Pick<HuddleSession, "active" | "meeting" | "standalone" | "roomId" | "huddleId" | "mode">) {
  return session.active && session.meeting && session.standalone &&
    session.roomId === session.huddleId && session.mode !== "3d";
}
