import { interview } from "@repo/contracts";
import type { Clip, Kind } from "./research";

export type Deep = interview.StudioReport;
export type Source = {
  sharedKey?: string;
  personId?: string;
  personal?: boolean;
  who: string;
  role: string;
  scope: string;
  q: string;
  a: string;
  mark: string;
  at?: string;
  probe?: string;
  follow?: string;
  note?: string;
};
export type Study = {
  id: "single" | "panel" | "live";
  name: string;
  type: string;
  people: string;
  title: string;
  scope: string;
  direction?: string;
  premise: string;
  decision: { title: string; body: string; refs: number[] };
  diagram: string;
  origin: string;
  branches: Deep["branches"];
  limit: string;
  sources: Source[];
  analysis: Deep;
};
export type Material = {
  kind: Kind;
  clips: Clip[];
  name: string;
  brief: string;
  version: number;
  plannedPeople?: number;
  plannedAnswers?: number;
};
export function questionNumber(c: Clip) {
  const label = c.scope === "common" ? "共有题" : c.scope === "personal" ? "专属题" : "";
  return (label ? label + " · " : "") + "Q" + String(c.num).padStart(2, "0");
}

export function studyFor(material: Material, analysis: Deep, ai: boolean, title?: string): Study {
  const { kind, clips, name, version, plannedPeople, plannedAnswers } = material;
  const sim = kind === "sim";
  const count = new Set(clips.map((c) => c.person)).size;
  const noun = sim ? "数字专家" : "受访者";
  const scope =
    "提纲 v" +
    version +
    " · 已纳入 " +
    count +
    " / " +
    (plannedPeople ?? count) +
    " 位" +
    noun +
    "，" +
    clips.length +
    " / " +
    (plannedAnswers ?? clips.length) +
    " 条回答。";
  const quotes = new Map(analysis.audit.map((t) => [t.n, t.quote]));
  return {
    id: sim ? (count === 1 ? "single" : "panel") : "live",
    name,
    title: title || analysis.title,
    type: sim ? "模拟专家报告" : kind === "group" ? "综合访谈报告" : "单场访谈报告",
    people: count + " 位" + noun,
    scope,
    direction: material.brief.trim(),
    premise:
      (ai ? "AI 分析" : "本地初稿") +
      " · " +
      (sim
        ? "依据数字专家的模拟回答提出假设，未经真人验证。"
        : "只纳入已获授权且已校对的回答，分析建议需结合实际情境验证。"),
    decision: { title: analysis.headline, body: analysis.verdict, refs: analysis.summaryRefs },
    diagram: "哪些信号会改变判断",
    origin: "核对关键条件",
    branches: analysis.branches,
    limit: sim
      ? count === 1
        ? "仅有一位数字专家，不能据此判断共识、分歧或真实用户行为。"
        : "模拟角色的观点不能用于估计真实人群比例，独立样本仍需通过真人访谈获取。"
      : "未获授权、未作答和未校对的内容均未计入。专属题仅反映被提问者的经历，未提及不代表否认。研究员笔记与原话分列。",
    sources: clips.map((c, i) => {
      const [person, ...role] = c.actor.split(" · ");
      return {
        personId: c.person,
        sharedKey:
          c.scope === "common" && c.questionId?.trim() && c.q.trim()
            ? JSON.stringify([c.questionId, c.q.trim()])
            : undefined,
        personal: c.scope === "personal",
        who: sim ? person || c.person : c.person,
        role: sim ? role.join(" · ") : c.actor,
        scope: questionNumber(c),
        q: c.q,
        a: c.txt,
        mark: quotes.get(i + 1) ?? "",
        at: c.time,
        probe: c.probe,
        follow: c.follow,
        note: c.note,
      };
    }),
    analysis,
  };
}

// The studio revision also changes on navigation and title edits. Bind a result
// to the eligible material instead, including its order (citations are 1-based).
export async function fingerprint({ kind, clips, brief, version }: Material) {
  const bytes = new TextEncoder().encode(
    JSON.stringify([
      kind,
      brief,
      version,
      clips.map((c) => [
        c.person,
        c.actor,
        c.scope,
        c.questionId,
        c.num,
        c.q,
        c.txt,
        c.probe,
        c.follow,
        c.time,
      ]),
    ]),
  );
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (x) => x.toString(16).padStart(2, "0")).join("");
}

export function checkedAnalysis(value: unknown, clips: Clip[]): Deep | undefined {
  const result = interview.StudioReport.safeParse(value);
  return result.success && interview.studioReportMatchesSources(result.data, clips) ? result.data : undefined;
}

export type SavedReport = { fingerprint: string; title?: string; analysis?: Deep; previous?: Deep };
export function readReport(input: unknown, key: string, clips: Clip[]): SavedReport | undefined {
  if (!key || !input || typeof input !== "object" || !("fingerprint" in input) || input.fingerprint !== key)
    return;
  const cached = input as Record<string, unknown>;
  return {
    fingerprint: key,
    title: typeof cached.title === "string" ? cached.title.trim().slice(0, 256) : undefined,
    analysis: checkedAnalysis(cached.analysis, clips),
    previous: checkedAnalysis(cached.previous, clips),
  };
}
