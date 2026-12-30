import { instantAccess, readTicket } from "../meeting-link";
import { meetingCode } from "../meeting-code";
import { clock, dateKey, endLabel, searchKey, type Entry } from "./schedule";

export function planInvitation(entry: Entry) {
  const { title, code, roomName, plan, start } = entry;
  if (!plan) return "";
  return [
    title.replace(/[\r\n]+/g, " "),
    "会议号 " + code,
    dateKey(start) +
      " " +
      clock(start) +
      " – " +
      endLabel(plan) +
      "（" +
      Intl.DateTimeFormat().resolvedOptions().timeZone +
      "）",
    roomName.replace(/[\r\n]+/g, " ") + " · 仅原会话成员可加入",
  ].join("\n");
}

type Result = { entry: Entry } | { previewId: string } | { digits: string } | { error: string };
export const unavailable = "会议不存在、已结束或你没有访问权限。";
const invalid = "请输入 9 位数字会议号，或粘贴本工作区的会议链接或邀请。";

// Never navigate to pasted content. Resolve it against the current viewer's
// agenda, requiring both identifiers when a live session link was provided.
export function resolveInvitation(raw: string, entries: Entry[], origin: string): Result {
  // Older links copied out of Markdown may still contain an escaped ampersand.
  raw = raw.replace(/\\&(?=meeting=)/g, "&");
  const links = raw.match(/https?:\/\/[^\s，。；、]+/gi) ?? [];
  // A copied standalone invitation contains a free-form title, the access
  // notice, then its link. Numbers in the title are never meeting codes.
  const lines = raw.trim().split(/\r?\n/);
  const instantText = lines.length === 3 && lines[1] === "仅本组织成员可凭邀请链接加入" && lines[2] === links[0];
  const fullText = lines.length === 4 && lines[3] === links[0] &&
    (lines[2] === instantAccess || lines[2]?.endsWith(" · 仅原会话成员可加入")) && lines[1]?.startsWith("会议号 ");
  const body = (instantText ? "" : fullText ? lines[1]! : raw.replace(links[0] ?? "", "")).normalize("NFKC").trim();
  // A labeled number can sit between a title and a time on the same line.
  // Ignore dates and times, but never choose between two possible numbers.
  const labels = body.split(/会议号\s*:?\s*/);
  const candidates = body.match(/(?<!\d)\d{3}(?:[ \t‐‑–—-]*\d{3}){2}(?!\d)/g) ?? [];
  if (labels.length > 2 || links.length > 1 || candidates.length > 1) {
    return { error: "一次只能加入一场会议，请粘贴单份邀请。" };
  }
  if (labels.length === 2 && (!candidates[0] || !labels[1]?.startsWith(candidates[0]))) {
    return { error: invalid };
  }
  const digits = searchKey(labels.length === 2 ? candidates[0]! : body);
  if (links.length) {
    let url: URL;
    try {
      url = new URL(links[0]!);
    } catch {
      return { error: invalid };
    }
    if (url.origin !== origin || url.username || url.password) return { error: invalid };
    const path = /^\/m\/([^/]+)\/?$/.exec(url.pathname);
    const compact = path?.[1] ?? (url.pathname === "/workspace/meetings" ? url.searchParams.get("invite") : null);
    let id: string;
    let standalone: boolean;
    let entry: Entry | undefined;
    if (compact) {
      if (url.searchParams.has("room") || url.searchParams.has("meeting") ||
          url.searchParams.getAll("invite").length !== (path ? 0 : 1)) return { error: invalid };
      const ticket = readTicket(compact);
      if (!ticket) return { error: invalid };
      ({ id, standalone } = ticket);
      entry = entries.find((e) => e.live?.huddleId === id && !!e.live.standalone === standalone);
    } else {
      if (!["/workspace/messages", "/workspace/meetings"].includes(url.pathname) ||
        url.searchParams.getAll("room").length !== 1 || url.searchParams.getAll("meeting").length !== 1) {
        return { error: invalid };
      }
      const roomId = url.searchParams.get("room");
      id = url.searchParams.get("meeting") ?? "";
      if (!id || !roomId) return { error: invalid };
      entry = entries.find((e) => e.roomId === roomId && e.live?.huddleId === id);
      standalone = roomId === id && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id);
    }
    if ((!entry || instantText) && !standalone) return { error: unavailable };
    if (candidates.length && searchKey(entry?.code ?? meetingCode(id)) !== digits) {
      return { error: "邀请中的会议号与链接不一致。" };
    }
    return entry ? { entry } : { previewId: id };
  }
  if (!/^\d{9}$/.test(digits)) return { error: invalid };
  const matches = entries.filter((e) => searchKey(e.code) === digits);
  if (matches.length > 1) return { error: "有多场会议使用此号码，请从日程中选择对应的会议。" };
  return matches[0] ? { entry: matches[0] } : { digits };
}
