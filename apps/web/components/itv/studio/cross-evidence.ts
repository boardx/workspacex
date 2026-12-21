import { projectStudy, readStudy } from "./live-data";
import { getStudio } from "./studio-store";

export type CrossSession = { id: string; name: string; version: number };
export type Source = {
  n: number;
  session: number;
  person: string;
  role: string;
  time: string;
  num: number;
  question: string;
  answer: string;
};
export type Topic = {
  name: string;
  scope: "共有题" | "专属题";
  sources: Source[];
  cells: Map<number, Source[]>;
};
export type Mark = "支持" | "反例";
export type Marks = ReadonlyMap<number, Mark>;

export const sessionCode = (index: number) => "S" + String(index + 1).padStart(2, "0");
export const topicName = (topic: Topic) => topic.scope + " · " + topic.name;
export const origin = (s: Source) =>
  [sessionCode(s.session), s.person, s.role, "Q" + String(s.num).padStart(2, "0"), s.time]
    .filter(Boolean)
    .join(" · ");

// Don't retain StudioData here. Only the eligible, explicitly projected fields
// may reach the matrix, the report or the file. A session is never a person.
export async function loadEvidence(scope: string, sessions: readonly CrossSession[]) {
  if (new Set(sessions.map((s) => s.id)).size !== sessions.length || sessions.length < 2)
    throw new Error("请选择至少两场不同的真人访谈。");
  const topics = new Map<string, Topic>();
  let n = 0;
  for (const [session, item] of sessions.entries()) {
    const record = await getStudio(scope, item.id).catch(() => null);
    const prefix = "「" + item.name + "」";
    if (!record || record.data?.mode !== "real")
      throw new Error(prefix + "无法读取，请检查访问权限和网络连接。");
    if (record.version !== item.version)
      throw new Error(prefix + "的内容或授权已更新。请返回历史访谈并刷新后重新选择。");
    const study = readStudy(record.data);
    const clips = study?.locked ? projectStudy(study).clips : [];
    if (!study || !clips.length)
      throw new Error(prefix + "没有可纳入的回答。请先确认提纲，取得授权并校对原话。");
    const labels = new Map(study.items.map((q) => [q.id, q.label.trim()]));
    for (const clip of clips) {
      const name = labels.get(clip.questionId!) || clip.q.trim();
      const scope = clip.scope === "common" ? "共有题" : "专属题";
      const key = JSON.stringify([scope, name]);
      let topic = topics.get(key);
      if (!topic) {
        topic = { name, scope, sources: [], cells: new Map() };
        topics.set(key, topic);
      }
      const source = {
        n: ++n,
        session,
        person: clip.person,
        role: clip.actor,
        num: clip.num,
        time: clip.time,
        question: clip.q,
        answer: clip.txt,
      };
      topic.sources.push(source);
      if (!topic.cells.has(session)) topic.cells.set(session, []);
      topic.cells.get(session)!.push(source);
    }
  }
  return Array.from(topics.values());
}

export function synthesize(topics: Topic[], marks: Marks, claims: Map<string, string>) {
  return topics.map((topic) => {
    const claim = claims.get(topicName(topic))?.trim();
    const support = topic.sources.filter((s) => marks.get(s.n) === "支持");
    const against = topic.sources.filter((s) => marks.get(s.n) === "反例");
    const count = new Set(support.map((s) => s.session)).size;
    const conflicts = !!support.length && !!against.length;
    const single = topic.cells.size === 1;
    const differs = new Set(topic.sources.map((s) => s.question.trim())).size > 1;
    const status = conflicts
      ? "支持与反例并存"
      : against.length
        ? "发现反例"
        : !claim
          ? "待归纳"
          : count >= 2
            ? "多场支持"
            : count === 1
              ? "单场支持"
              : "待核对";
    const next = conflicts
      ? "对照支持和反例所在场次的角色与情境，追问哪项条件改变了结果。"
      : against.length
        ? "复核反例并收窄判断的适用范围，再向其他场次核实。"
        : single
          ? "仅一场涉及该主题。请用同一问题补访其他场次。"
          : !claim
            ? "先根据原话写下可验证的判断，再核对支持材料和反例。"
            : count >= 2
              ? "向持不同观点的人追问失败案例，验证该判断的适用范围。"
              : "核对其他场次中相同情境的回答，补充支持材料或反例。";
    const detail = [
      topic.cells.size +
        " 场涉及，" +
        topic.sources.length +
        " 条原话，" +
        support.length +
        " 条标为支持，" +
        against.length +
        " 条标为反例。",
      differs && "提问措辞不同，请先核对语境。",
      !claim && marks.size > 0 && (support.length || against.length) && "尚未填写判断，分类仅供复核。",
    ]
      .filter(Boolean)
      .join("");
    return { topic, claim, status, detail, next };
  });
}
export type Findings = ReturnType<typeof synthesize>;
export const method =
  "按提纲主题和题型分组，仅纳入已获授权、已校对的真人回答。支持和反例由研究员标记。不同场次的同名编号不合并，未涉及不代表反对。";

export function overview(findings: Findings) {
  const shared = findings.filter((f) => f.topic.cells.size > 1).length;
  const aligned = findings.filter((f) => f.status === "多场支持").length;
  const split = findings.filter((f) => f.status === "支持与反例并存").length;
  return shared + " 个主题可跨场核对，" + aligned + " 项判断获多场支持，" + split + " 个主题同时有支持和反例。";
}

// Escape user-authored fields before inserting them into Markdown. Prefix
// every line of quoted material so formatting cannot escape the quote.
function safe(text: string) {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/[\\\x60*_[\]~|#+!\-]/g, "\\$&")
    .replace(/\r\n?|\n/g, "\n> ");
}
export function crossMarkdown(sessions: readonly CrossSession[], findings: Findings, marks: Marks) {
  return [
    "# 跨场综合报告",
    overview(findings),
    "## 研究范围与方法",
    method,
    ...sessions.map((s, i) => sessionCode(i) + "　" + safe(s.name)),
    "## 共识、分歧与后续行动",
    ...findings.flatMap(({ topic, claim, status, detail, next }) => [
      "### " + safe(topicName(topic)) + "　" + status,
      claim ? "待验证判断　" + safe(claim) : "尚未填写待验证判断",
      detail,
      "建议　" + next,
      ...topic.sources.flatMap((s) => [
        "#### [" + s.n + "] " + safe(origin(s)) + "　" + (marks.get(s.n) ?? "未标记"),
        "提问　" + safe(s.question),
        "> " + safe(s.answer),
      ]),
    ]),
  ].join("\n\n");
}
