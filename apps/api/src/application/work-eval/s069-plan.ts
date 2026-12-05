import { rounded, type loadRoadmap } from "./s069-sources";
import type { Adjustment, S069EvidenceRef, Horizon, Initiative, Input, Item, S069Kind } from "./s069-types";

export type Loaded = Exclude<ReturnType<typeof loadRoadmap>, { error: unknown }>;
const effort = (row: Initiative) => "personWeeks" in row.estimate ? row.estimate.personWeeks : row.estimate.appetiteWeeks;
export const horizonIndex = { now: 0, next: 1, later: 2 } as const;
const horizons: Horizon[] = ["now", "next", "later"];
export const itemId = (initiativeId: string) => `roadmap-${initiativeId}`;
function label(end: string) {
  const year = end.slice(0, 4);
  const month = Number(end.slice(5, 7));
  return month % 3 === 0 ? `${year}-Q${month / 3}` : end.slice(0, 7);
}

export function arrange(input: Input, context: Loaded, full: boolean) {
  const { asOf, periods, ranks, targets, outcomes, ledger, evidence } = context;
  const rows = new Map(input.initiatives.map(row => [row.initiativeId, row]));
  const dependencies = new Map(input.initiatives.map(row => [row.initiativeId, (input.dependencies ?? []).filter(dep => dep.from === row.initiativeId)]));
  const rank = (row: Initiative) => ranks.get(row.initiativeId) ?? Number.MAX_SAFE_INTEGER;
  const deadline = (row: Initiative): Horizon | undefined => !row.hardDeadline ? undefined
    : row.hardDeadline.date <= periods.now.end ? "now" : row.hardDeadline.date <= periods.next.end ? "next" : "later";
  const refs = (row: Initiative): S069EvidenceRef[] => evidence.filter(item => item.record.initiatives.includes(row.initiativeId)).map(item => item.ref);
  const sorted = [...input.initiatives].sort((a, b) => rank(a) - rank(b) || a.initiativeId.localeCompare(b.initiativeId, "en"));
  const hardNow = full ? sorted.filter(row => deadline(row) === "now" && row.hardDeadline!.date >= asOf)
    .sort((a, b) => a.hardDeadline!.date.localeCompare(b.hardDeadline!.date) || rank(a) - rank(b)) : [];
  const order: Initiative[] = [];
  const seen = new Set<string>();
  const hardTime = new Set<string>();
  function place(row: Initiative, urgent: boolean) {
    if (seen.has(row.initiativeId)) return;
    seen.add(row.initiativeId);
    if (urgent) hardTime.add(row.initiativeId);
    for (const dep of dependencies.get(row.initiativeId) ?? []) {
      const related = rows.get(dep.to);
      if (related) place(related, urgent);
    }
    order.push(row);
  }
  for (const row of hardNow) place(row, true);
  for (const row of sorted) place(row, false);

  const results = new Map<string, Item>();
  const adjustments: Adjustment[] = [];
  const notDoing: { initiativeId: string; reason: "capacity" | "unanchored" | "evidence-against" | "strategy"; note: string }[] = [];
  const used = { feature: 0, health: 0 };
  for (const row of order) {
    const id = row.initiativeId;
    const identity = itemId(id);
    const due = deadline(row);
    const deps = dependencies.get(id) ?? [];
    const anchored = !!row.outcomeId && outcomes.has(row.outcomeId);
    const unavailable = deps.some(dep => !results.has(dep.to));
    if (unavailable || row.hardDeadline && (row.hardDeadline.date < asOf || row.hardDeadline.date > periods.laterEnd)) {
      notDoing.push({ initiativeId: id, reason: unavailable ? "strategy" : "capacity",
        note: unavailable ? "A prerequisite could not be scheduled." : "The recorded deadline is outside the current planning horizon." });
      adjustments.push({ itemId: identity, rule: unavailable ? "B3" : "C3", from: due ?? "now", to: "not-doing" });
      continue;
    }
    const prerequisite = Math.max(0, ...deps.map(dep => horizonIndex[results.get(dep.to)!.horizon]));
    let horizon = anchored ? "now" as Horizon : "later" as Horizon;
    let reason: NonNullable<Item["rankOverride"]>["reason"] | undefined;
    if (prerequisite > horizonIndex[horizon]) {
      const next = horizons[prerequisite]!;
      adjustments.push({ itemId: identity, rule: "B3", from: horizon, to: next });
      horizon = next;
      reason = "dependency";
    }
    if (horizon === "now" && full && used[row.bucket] + effort(row) - ledger.buckets[row.bucket] > 1e-9) {
      horizon = "next";
      reason = "capacity";
      adjustments.push({ itemId: identity, rule: "C3", from: "now", to: horizon });
    }
    if (due && horizonIndex[horizon] > horizonIndex[due] && !adjustments.some(change => change.itemId === identity && change.from === due)) {
      adjustments.push({ itemId: identity, rule: "C3", from: due, to: horizon });
    }
    if (horizon === "now") used[row.bucket] += effort(row);
    if (!reason && hardTime.has(id) && horizon === "now" && sorted.some(candidate => rank(candidate) < rank(row) && !results.has(candidate.initiativeId))) {
      reason = row.hardDeadline ? "hard-deadline" : "dependency";
    }
    if (!reason && order.some(other => results.has(other.initiativeId) && rank(other) > rank(row))) {
      reason = "dependency";
    }
    const expected = anchored && row.outcomeId ? targets.get(row.outcomeId) : undefined;
    let commitment: Item["commitment"] = horizon === "later" ? "directional"
      : horizon === "now" && expected && "personWeeks" in row.estimate ? "committed" : "planned";
    if (full && horizon === "now" && deps.some(dep => (dep.type === "team" || dep.type === "external") && !dep.dependencyAcknowledged)) {
      adjustments.push({ itemId: identity, rule: "B4", from: "committed", to: "planned" });
      commitment = "planned";
    }
    if (full && horizon === "now" && commitment === "committed" && deps.some(dep => results.get(dep.to)?.commitment !== "committed")) {
      adjustments.push({ itemId: identity, rule: "B4", from: "committed", to: "planned" });
      commitment = "planned";
    }
    const output: Item = { itemId: identity, initiativeId: id, title: row.title, themeOutcomeId: anchored ? row.outcomeId! : null,
      horizon, commitment, ...(horizon === "later" ? {} : { targetWindow: label(periods[horizon].end) }),
      outcomeLink: anchored ? "anchored" : "unanchored", ...(expected && commitment === "committed" ? { expectedOutcome: expected } : {}),
      rank: ranks.get(id) ?? null, ...(reason ? { rankOverride: { reason, note: "Placement reflects the recorded dependency, deadline or bucket capacity." } } : {}),
      ...("appetiteWeeks" in row.estimate ? { appetiteWeeks: row.estimate.appetiteWeeks } : {}),
      dependsOn: deps.map(dep => itemId(dep.to)), evidenceRefs: refs(row) };
    results.set(id, output);
  }
  const items = [...results.values()];
  for (const item of items) {
    if (item.rankOverride || item.rank === null) continue;
    const displaced = items.find(other => other.rank !== null && other.rank < item.rank!
      && horizonIndex[other.horizon] > horizonIndex[item.horizon]);
    if (displaced) {
      const reason = displaced.rankOverride?.reason ?? (displaced.outcomeLink === "unanchored" ? "dependency" : "capacity");
      item.rankOverride = { reason, note: "A higher-ranked initiative is in a later horizon under the current planning constraints." };
    }
  }
  const scoped = items.filter(row => row.horizon !== "later");
  const share = (kind: S069Kind) => scoped.length ? rounded(scoped.filter(row => rows.get(row.initiativeId)?.kind === kind).length / scoped.length) : 0;
  const usable = ledger.buckets.feature + ledger.buckets.health;
  const total = used.feature + used.health;
  const nowLoad = usable > 0 ? rounded(total / usable) : total > 0 ? 2 : 0;
  const capacityLedger = { ...ledger, nowLoad, ...(nowLoad > .9 ? { loadWarning: "tight" } : {}),
    mix: { bet: share("bet"), incremental: share("incremental"), foundation: share("foundation") } };
  return { items, adjustments, notDoing, capacityLedger, used };
}

export type Schedule = ReturnType<typeof arrange>;

export function verifySchedule(input: Input, context: Loaded, schedule: Schedule) {
  const { periods, ranks } = context;
  const { items, adjustments, notDoing, used, capacityLedger } = schedule;
  const planned = new Map(items.map(row => [row.itemId, row]));
  const ids = [...items.map(row => row.initiativeId), ...notDoing.map(row => row.initiativeId)];
  if (ids.length !== input.initiatives.length || new Set(ids).size !== ids.length) return 9;
  for (const row of items) {
    if (row.horizon === "later" && (row.targetWindow || row.commitment !== "directional")) return 1;
    if (row.commitment === "committed" && (row.horizon !== "now" || row.outcomeLink !== "anchored" || !row.expectedOutcome)) return 2;
    if (row.dependsOn.some(dep => !planned.get(dep) || horizonIndex[planned.get(dep)!.horizon] > horizonIndex[row.horizon])) return 4;
    if (row.rank !== (ranks.get(row.initiativeId) ?? null) || row.rank !== null && !row.rankOverride && items.some(other =>
      other.rank !== null && other.rank < row.rank! && horizonIndex[other.horizon] > horizonIndex[row.horizon])) return 6;
  }
  if (capacityLedger.nowLoad > 1 || used.feature - capacityLedger.buckets.feature > 1e-9 || used.health - capacityLedger.buckets.health > 1e-9) return 3;
  for (const inputRow of input.initiatives) {
    if (!inputRow.hardDeadline) continue;
    const deadline = inputRow.hardDeadline.date;
    const row = planned.get(itemId(inputRow.initiativeId));
    const missed = !row || (row.horizon === "later" ? deadline < periods.later.start : deadline < periods[row.horizon].start);
    if (missed && !adjustments.some(adjustment => adjustment.itemId === itemId(inputRow.initiativeId))) return 5;
  }
  return undefined;
}
