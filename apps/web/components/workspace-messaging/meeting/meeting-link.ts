// The compact link binds the exact live session, even if its nine-digit number
// is reused. Linked invitations still require a match in the member's agenda.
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

export const instantAccess = "同一组织成员可凭会议号或链接加入";
