import { isSolutionWording } from "./s064-context";
import { fingerprint } from "./s021-company-evidence";
import { blockedBy, canonical, clean, confidenceSummary, keyForStatement, normalizeNeed, qualify, relevant, stepFor, weakest } from "./s065-policy";
import { dimensions, type Assessment, type Comparison, type Input, type Level, type LocatedFinding, type Opportunity, type Solution, type Unplaced } from "./s065-types";

export type S065Candidate = { text: string; rows: LocatedFinding[]; conflictKey?: string };
const abstract = /^(?:待验证[:：]\s*)?(?:改善体验|提高效率|优化流程|更好使用|improve the experience|improve efficiency|make it better)[。.!]?$/iu;
const level: Record<Level, number> = { unknown: 0, low: 1, medium: 2, high: 3 };
const link = { unproven: 0, indirect: 1, direct: 2 } as const;

function ordinal(row: Assessment) {
  return { evidenceStrength: level[row.evidenceStrength], severity: level[row.severity],
    breadth: level[row.breadth.level], outcomeLink: link[row.outcomeLink] };
}

export function compareSiblings(parentId: string, nodes: Opportunity[], evidenceOnly = false): Comparison {
  const compared = evidenceOnly ? dimensions.slice(0, 1) : dimensions;
  const rows = nodes.flatMap(node => !node.retired && node.assessment ? [{ id: node.oppId, values: ordinal(node.assessment) }] : []);
  const dominance: Comparison["dominance"] = [];
  const tradeoffs: Comparison["tradeoffs"] = [];
  for (const [i, a] of rows.entries()) for (const b of rows.slice(i + 1)) {
    const aAhead = compared.filter(key => a.values[key] > b.values[key]);
    const bAhead = compared.filter(key => b.values[key] > a.values[key]);
    if (aAhead.length && !bAhead.length) dominance.push({ winner: a.id, loser: b.id, strictOn: aAhead });
    else if (bAhead.length && !aAhead.length) dominance.push({ winner: b.id, loser: a.id, strictOn: bAhead });
    else tradeoffs.push({ a: a.id, b: b.id, aAhead, bAhead });
  }
  const losers = new Set(dominance.map(edge => edge.loser));
  return { parentId, dominance, tradeoffs, frontier: rows.filter(row => !losers.has(row.id)).map(row => row.id) };
}

function splitConflict(claim: string) {
  const sides = claim.split(/\s+(?:vs\.?|versus|whereas)\s+|\s*(?:与此相反|而成员|但成员|对立于|↔)\s*/iu);
  if (sides.length !== 2 || !sides.every(side => side.trim())) return [];
  const second = /而成员|但成员/u.test(claim) && !sides[1]?.startsWith("成员") ? `成员${sides[1]}` : sides[1];
  return [sides[0] ?? "", second ?? ""];
}

export function collectCandidates(input: Input, findings: LocatedFinding[], zh: boolean) {
  const candidates = new Map<string, S065Candidate>();
  const solutions: { text: string; origin: Solution["origin"] }[] = [];
  const unplaced: Unplaced[] = [];
  const add = (raw: string, rows: LocatedFinding[], conflictKey?: string) => {
    const original = clean(raw);
    if (!original) return;
    if (blockedBy(original, input.constraints)) {
      unplaced.push({ text: original, reason: "hard-constraint" });
      return;
    }
    const need = normalizeNeed(original, zh);
    if (!need) {
      if (isSolutionWording(original)) solutions.push({ text: original, origin: "reclassified-from-opportunity" });
      return;
    }
    const key = canonical(need);
    const previous = candidates.get(key);
    if (!previous) candidates.set(key, { text: need, rows, ...(conflictKey ? { conflictKey } : {}) });
    else {
      const known = new Set(previous.rows.map(row => row.ref));
      const fresh = rows.filter(row => !known.has(row.ref));
      if (fresh.length) previous.rows.push(...fresh);
      else if (!rows.length) unplaced.push({ text: original, reason: "duplicate" });
      if (conflictKey) previous.conflictKey ??= conflictKey;
    }
  };
  for (const row of findings) {
    if (row.finding.kind !== "conflict") add(row.finding.claim, [row]);
    else {
      const sides = splitConflict(row.finding.claim);
      if (!sides.length) unplaced.push({ text: clean(row.finding.claim), reason: "off-outcome" });
      for (const side of sides) add(side, [row], row.ref);
    }
  }
  for (const raw of input.seedOpportunities ?? []) add(raw, []);
  return { candidates: [...candidates.values()], solutions, unplaced };
}

function nextIds(existing: Opportunity[]) {
  let next = Math.max(0, ...existing.map(row => Number(/^O(\d+)$/u.exec(row.oppId)?.[1] ?? 0)));
  return () => `O${++next}`;
}

function newOpportunity(next: () => string, candidate: S065Candidate, steps: string[], zh: boolean): Opportunity {
  return {
    oppId: next(), parentId: "root", journeyStep: stepFor(candidate.text, steps),
    statement: qualify(candidate.text, candidate.rows, zh),
    grounding: candidate.rows.length ? { kind: "evidence", findingIds: [...new Set(candidate.rows.map(row => row.ref))], ceiling: weakest(candidate.rows) }
      : { kind: "assumption" },
    tooAbstract: abstract.test(candidate.text), solutions: [],
  };
}

export function populateTree(candidates: S065Candidate[], prior: Opportunity[], steps: string[], zh: boolean, known: Map<string, LocatedFinding>) {
  const rows = structuredClone(prior);
  const find = new Map(rows.map(row => [keyForStatement(row.statement), row]));
  const next = nextIds(prior);
  const conflicts = new Map<string, Opportunity[]>();
  for (const candidate of candidates) {
    const key = canonical(candidate.text);
    const preview = keyForStatement(qualify(candidate.text, candidate.rows, zh));
    const stableMatches = rows.filter(node => key.length > 100 && preview.slice(0, 70) === keyForStatement(node.statement).slice(0, 70)
      && node.grounding.kind === "evidence" && node.grounding.findingIds.some(ref => candidate.rows.some(source => source.ref === ref)));
    let row = find.get(key) ?? (stableMatches.length === 1 ? stableMatches[0] : undefined);
    if (!row) {
      row = newOpportunity(next, candidate, steps, zh);
      rows.push(row);
      find.set(key, row);
    } else if (!row.retired && candidate.rows.length) {
      const retained = row.grounding.kind === "evidence" ? row.grounding.findingIds : [];
      const refs = [...new Set([...retained, ...candidate.rows.map(source => source.ref)])];
      const linked = refs.flatMap(ref => known.get(ref) ?? []);
      row.grounding = { kind: "evidence", findingIds: refs, ceiling: weakest(linked) };
      row.statement = qualify(candidate.text, linked, zh);
    }
    if (row.parentId === "root" && (!row.journeyStep || !steps.includes(row.journeyStep))) row.journeyStep = stepFor(candidate.text, steps);
    if (candidate.conflictKey) {
      const current = conflicts.get(candidate.conflictKey) ?? [];
      current.push(row);
      conflicts.set(candidate.conflictKey, current);
    }
  }
  for (const pair of conflicts.values()) {
    const [a, b] = pair;
    if (pair.length === 2 && a && b && a.oppId !== b.oppId) {
      a.conflictWith = b.oppId;
      b.conflictWith = a.oppId;
    }
  }
  return { rows, next };
}

export function limitSiblings(rows: Opportunity[], next: () => string, known: Map<string, LocatedFinding>, zh: boolean, unplaced: Unplaced[]) {
  const activeRoot = () => rows.filter(row => row.parentId === "root" && !row.retired);
  while (activeRoot().length > 7) {
    const occupied = new Set(rows.map(row => row.parentId));
    const buckets = new Map<string, Opportunity[]>();
    for (const row of activeRoot()) {
      if (occupied.has(row.oppId)) continue;
      const step = row.journeyStep ?? "";
      const bucket = buckets.get(step) ?? [];
      bucket.push(row);
      buckets.set(step, bucket);
    }
    const found = [...buckets].find(([, bucket]) => bucket.length >= 2);
    if (!found) break;
    const [step, bucket] = found;
    const peers = rows.filter(row => row.parentId === "root" && row.journeyStep === step
      && !row.retired && occupied.has(row.oppId)).length;
    const place = bucket.slice(0, 7);
    const refs = [...new Set(place.flatMap(row => row.grounding.kind === "evidence" ? row.grounding.findingIds : []))];
    const linked = refs.flatMap(ref => known.get(ref) ?? []);
    const group = peers ? zh ? `（同阶段第 ${peers + 1} 组）` : ` (group ${peers + 1})` : "";
    const parent = newOpportunity(next, { text: zh ? `参与者在“${step}”环节需要顺利完成相关任务${group}`
      : `Participants need fewer obstacles in the “${step}” stage${group}`, rows: linked }, [step], zh);
    rows.push(parent);
    for (const child of place) {
      child.parentId = parent.oppId;
      delete child.journeyStep;
    }
  }
  const extras = rows.filter(row => row.parentId === "root" && !row.retired).slice(7);
  const drop = new Set(extras.map(row => row.oppId));
  for (const row of rows) if (drop.has(row.parentId)) drop.add(row.oppId);
  for (let i = rows.length - 1; i >= 0; i--) {
    const row = rows[i];
    if (row && drop.has(row.oppId)) {
      unplaced.push({ text: row.statement, reason: "off-outcome" });
      rows.splice(i, 1);
    }
  }
  for (const row of rows) if (row.conflictWith && drop.has(row.conflictWith)) delete row.conflictWith;
}

export function parkExcluded(rows: Opportunity[], constraints: Input["constraints"], unplaced: Unplaced[]) {
  const byId = new Map(rows.map(row => [row.oppId, row]));
  const excluded = new Set(rows.filter(row => !row.retired && blockedBy(row.statement, constraints)).map(row => row.oppId));
  for (const node of rows) {
    let cursor = byId.get(node.parentId);
    const visited = new Set<string>();
    while (cursor && !visited.has(cursor.oppId)) {
      if (excluded.has(cursor.oppId)) {
        excluded.add(node.oppId);
        break;
      }
      visited.add(cursor.oppId);
      cursor = byId.get(cursor.parentId);
    }
  }
  const parked = rows.filter(row => excluded.has(row.oppId));
  for (const row of parked) unplaced.push({ text: row.statement, reason: "hard-constraint" });
  return rows.filter(row => !excluded.has(row.oppId)).map(row => {
    if (row.conflictWith && excluded.has(row.conflictWith)) delete row.conflictWith;
    return row;
  });
}

export function attachSolutions(rows: Opportunity[], candidates: { text: string; origin: Solution["origin"] }[], unplaced: Unplaced[], zh: boolean) {
  for (const candidate of candidates) {
    const text = clean(candidate.text);
    if (!text) continue;
    const active = rows.filter(row => !row.retired && !rows.some(child => !child.retired && child.parentId === row.oppId)
      && relevant(row.statement, text));
    const chosen = active.length === 1 ? active[0] : undefined;
    if (!chosen) unplaced.push({ text, reason: "solution-without-need" });
    else if (!chosen.solutions.some(solution => canonical(solution.text) === canonical(text))) {
      const solutionId = `solution-${fingerprint([chosen.oppId, canonical(text)]).slice(0, 16)}`;
      chosen.solutions.push({ solutionId, text, origin: candidate.origin, riskiestAssumption: confidenceSummary(text, zh) });
    }
  }
}
