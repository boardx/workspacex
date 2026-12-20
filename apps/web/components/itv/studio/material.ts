export const fmt = (seconds: number) =>
  [Math.floor(seconds / 60), Math.floor(seconds % 60)].map((x) => String(x).padStart(2, "0")).join(":");
export const pretty = (s: string, n = 100) => (s.length <= n ? s : s.slice(0, n) + "…");
// Topic text can be a full paragraph. Don't split a surrogate pair in a persisted question.
export const topicExcerpt = (brief: string) => {
  const topic = brief.trim().replace(/\s+/gu, " ");
  return topic.length > 60 ? topic.slice(0, 60).replace(/[\ud800-\udbff]$/, "") + "…" : topic || "本次访谈";
};
export const qid = (i: number) => "Q" + String(i + 1).padStart(2, "0");
