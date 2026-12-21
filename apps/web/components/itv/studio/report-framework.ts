import type { Study } from "./deep-model";

// Public dimension IDs match the overview links, independent of chapter order.
export const reportFramework = [
  { id: "summary", label: "研究摘要", detail: "关键发现与影响", target: "chapter0", chapter: 0 },
  { id: "method", label: "研究方法", detail: "访谈对象与过程", target: "chapter8", chapter: 8 },
  { id: "questions", label: "问题分析", detail: "逐题对照与主题归纳", target: "chapter1", chapter: 1 },
  { id: "evidence", label: "证据索引", detail: "支持材料与反例", target: "report-evidence", chapter: 8 },
  { id: "decision", label: "决策建议", detail: "建议行动及依据", target: "chapter3", chapter: 3 },
  { id: "limits", label: "研究局限", detail: "适用范围与未知项", target: "report-limits", chapter: 8 },
  { id: "actions", label: "后续行动", detail: "补访对象与验证计划", target: "chapter6", chapter: 6 },
] as const;

// Group by the exact prompt as well as its ID. A changed prompt or a personal
// question must never make a single person's account look cross-validated.
export function answerCoverage(s: Study) {
  const groups = new Map<string, number[]>();
  let personal = 0,
    follow = 0;
  s.sources.forEach((x, i) => {
    if (x.personal) personal++;
    if (x.follow?.trim()) follow++;
    if (!x.sharedKey) return;
    const row = groups.get(x.sharedKey) ?? [];
    row.push(i);
    groups.set(x.sharedKey, row);
  });
  const comparable = Array.from(groups.values()).filter(
    (list) => new Set(list.map((i) => s.sources[i]!.personId)).size > 1,
  );
  return { comparable, personal, follow, shared: groups.size };
}

export function researchContext(s: Study) {
  const { comparable, personal, follow, shared } = answerCoverage(s);
  const human = s.id === "live";
  const single = new Set(s.sources.map((x) => x.personId ?? x.who)).size < 2;
  const method = human
    ? "按受访者代号整理已获授权、逐条校对的回答。保留提问和原话，有时间标记的回答同时列出时间点。"
    : "按数字专家角色整理模拟问答。追问与初次回答关联保留，同一角色的追问不另计人数。";
  const actors = human ? "受访者" : "数字专家";
  const coverage = shared
    ? `有回答的共有题共 ${shared} 道，其中 ${comparable.length} 道有至少两位${actors}回答同一提问。`
    : "没有可按同一提问对照的共有题。";
  const comparison = single
    ? human
      ? "仅反映一位受访者的经历，尚无法判断其他人是否遇到相同情况。"
      : ""
    : comparable.length
      ? "仅在同题下比较不同回答。说法一致也不能据此推断发生频率或因果关系。"
      : `尚无两位${actors}对同一道共有题的回答，无法判断不同视角是否一致。`;
  return {
    method,
    coverage: coverage + `专属题回答 ${personal} 条，追问回答 ${follow} 条。`,
    limits: s.limit + comparison,
  };
}
