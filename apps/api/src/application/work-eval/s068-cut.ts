import { buckets, type Appetite, type Input, type Pin, type Ranked } from "./s068-types";

export function requiredScope(rows: Ranked[], pins: Pin[]) {
  const byId = new Map(rows.map(row => [row.candidate.candidateId, row]));
  const reserved = new Set<string>();
  let total = 0;
  let estimated = true;
  function add(id: string) {
    if (reserved.has(id)) return;
    reserved.add(id);
    const row = byId.get(id);
    if (!row?.effort) estimated = false;
    total += row?.effort ?? 0;
    for (const dep of row?.candidate.dependsOn ?? []) add(dep);
  }
  for (const pin of pins) add(pin.candidateId);
  return { reserved, total, estimated };
}

type Omission = "over-appetite" | "low-band" | "dependency-blocked" | "superseded";
export function cutScope(input: Input, ranked: Ranked[], reserve: ReturnType<typeof requiredScope>, unstable: Set<string>, fallback: Appetite, selected?: string) {
  const appetite = input.appetite ?? fallback;
  const must = [...reserve.reserved];
  const should: string[] = [];
  const could: string[] = [];
  const wont: { candidateId: string; wontReason: Omission }[] = [];
  const included = new Set(must);
  let used = reserve.total;
  let noFit = false;
  for (const row of ranked) {
    const { candidateId, dependsOn } = row.candidate;
    if (included.has(candidateId)) continue;
    let omission: Omission | undefined;
    if (dependsOn?.some(dep => !included.has(dep))) omission = "dependency-blocked";
    else if (input.mode === "solution-select" && candidateId !== selected) omission = selected ? "superseded" : "low-band";
    else if (used + row.effort - appetite.amount > 1e-9 || noFit) {
      omission = "over-appetite";
      if (!input.allowGapFill) noFit = true;
    }
    if (omission) {
      if (unstable.has(candidateId)) could.push(candidateId);
      else wont.push({ candidateId, wontReason: omission });
    } else {
      if (input.mode !== "solution-select" && used < appetite.amount * .6) must.push(candidateId);
      else should.push(candidateId);
      used += row.effort;
      included.add(candidateId);
    }
  }
  const selection = selected && included.has(selected) ? selected : undefined;
  return { appetite, used: Math.min(used, appetite.amount), must, should, could, wont, ...(selection ? { selected: selection } : {}) };
}

export function portfolio(rows: Ranked[], selected?: Set<string>) {
  const eligible = rows.filter(row => !selected || selected.has(row.candidate.candidateId));
  const total = eligible.reduce((sum, row) => sum + row.effort, 0);
  const stats = buckets.map(bucket => [bucket, eligible.filter(row => (row.candidate.bucket ?? "unclassified") === bucket)
    .reduce((sum, row) => sum + row.effort, 0)] as const);
  const warning = total > 0 && stats.some(([, sum]) => sum === total) ? "single-bucket"
    : total > 0 && stats.find(([bucket]) => bucket === "big-bet")?.[1] === 0 ? "no-big-bet" : undefined;
  return { share: Object.fromEntries(stats.map(([name, sum]) => [name, total ? (sum / total).toFixed(4) : "0"])),
    ...(warning ? { portfolioWarning: warning } : {}) };
}
