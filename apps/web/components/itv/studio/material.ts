export const fmt = (seconds: number) =>
  [Math.floor(seconds / 60), Math.floor(seconds % 60)].map((x) => String(x).padStart(2, "0")).join(":");
export const pretty = (s: string, n = 100) => (s.length <= n ? s : s.slice(0, n) + "…");
export const qid = (i: number) => "Q" + String(i + 1).padStart(2, "0");
