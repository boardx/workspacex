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

type Result = { entry: Entry } | { error: string };
const unavailable = "会议不存在、已结束或你没有访问权限。";
const invalid = "请输入 9 位数字会议号，或粘贴本工作区的会议链接或邀请。";

// Never navigate to pasted content. Resolve it against the current viewer's
// agenda, requiring both identifiers when a live session link was provided.
export function resolveInvitation(raw: string, entries: Entry[], origin: string): Result {
  const links = raw.match(/https?:\/\/[^\s，。；、]+/gi) ?? [];
  const body = raw.replace(links[0] ?? "", "").normalize("NFKC").trim();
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
    if (
      url.origin !== origin ||
      url.username ||
      url.password ||
      !["/workspace/messages", "/workspace/meetings"].includes(url.pathname) ||
      url.searchParams.getAll("room").length !== 1 ||
      url.searchParams.getAll("meeting").length !== 1
    )
      return { error: invalid };
    const entry = entries.find(
      (e) =>
        e.roomId === url.searchParams.get("room") && e.live?.huddleId === url.searchParams.get("meeting"),
    );
    if (!entry) return { error: unavailable };
    if (candidates.length && searchKey(entry.code) !== digits) return { error: "邀请中的会议号与链接不一致。" };
    return { entry };
  }
  if (!/^\d{9}$/.test(digits)) return { error: invalid };
  const matches = entries.filter((e) => searchKey(e.code) === digits);
  if (matches.length > 1) return { error: "有多场会议使用此号码，请从日程中选择对应的会议。" };
  return matches[0] ? { entry: matches[0] } : { error: unavailable };
}
