import { utcTime } from "./s168-calendar";
import { daysBetween, inWindow, tenderException } from "./s030-review-policy";
import type { AgingBasis, Closed, Money, Opportunity, ReviewInput, ReviewedDeal, SnapshotRow, Stage, S030Window } from "./s030-pipeline-types";

function percentile(values: number[], q: number) {
  if (!values.length) return null;
  const sorted = values.slice().sort((a, b) => a - b);
  const index = (sorted.length - 1) * q;
  const left = sorted[Math.floor(index)]!;
  return left + (sorted[Math.ceil(index)]! - left) * (index % 1);
}
const proportions = (values: number[]) => ({ p50: percentile(values, 0.5), p90: percentile(values, 0.9) });
const average = (values: number[]) => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
const ordered = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;

export function stageFlow(stages: Stage[], records: Opportunity[], reviewed: ReviewedDeal[], prior: Map<string, SnapshotRow>,
  input: ReviewInput, window: S030Window) {
  const entrances = new Map<string, Set<string>>();
  const departures = new Map<string, Set<string>>();
  function count(table: Map<string, Set<string>>, stage: string, id: string) {
    const deals = table.get(stage) ?? new Set<string>();
    deals.add(id);
    table.set(stage, deals);
  }
  for (const row of records) {
    const history = row.stageHistory ?? [];
    const previous = prior.get(row.opportunityId);
    history.forEach((entry, i) => {
      if (!inWindow(entry.enteredAt, window)) return;
      const from = history[i - 1]?.stage;
      if (entry.stage !== from) {
        count(entrances, entry.stage, row.opportunityId);
        if (from) count(departures, from, row.opportunityId);
      }
    });
    if (previous && previous.stage !== row.stage && !history.some(entry => inWindow(entry.enteredAt, window))) {
      count(entrances, row.stage, row.opportunityId);
      count(departures, previous.stage, row.opportunityId);
    } else if (!previous && !history.length && inWindow(row.createdAt, window)) count(entrances, row.stage, row.opportunityId);
  }
  return stages.map(stage => {
    const group = reviewed.filter(row => row.deal.stage === stage.name);
    const age: Record<AgingBasis, number[]> = { "stage-entry": [], "created-date": [] };
    const amount = new Map<string, number>();
    const slowAmount = new Map<string, number>();
    const datedAmount = new Map<string, number>();
    const median = input.baseline?.stageMedianDays && Object.hasOwn(input.baseline.stageMedianDays, stage.name)
      ? input.baseline.stageMedianDays[stage.name] : undefined;
    for (const row of group) {
      age[row.deal.agingBasis].push(row.daysInStage);
      if (row.deal.amount === "blank") continue;
      const { currency, amount: value } = row.deal.amount;
      amount.set(currency, (amount.get(currency) ?? 0) + value);
      if (row.deal.agingBasis !== "stage-entry") continue;
      datedAmount.set(currency, (datedAmount.get(currency) ?? 0) + value);
      if (median && row.daysInStage > 2 * median.median) slowAmount.set(currency, (slowAmount.get(currency) ?? 0) + value);
    }
    const mixed = !!age["stage-entry"].length && !!age["created-date"].length;
    const single: AgingBasis = age["created-date"].length ? "created-date" : "stage-entry";
    const daysInStage = mixed ? { basis: "mixed-split", p50: null, p90: null,
      byBasis: { "stage-entry": proportions(age["stage-entry"]), "created-date": proportions(age["created-date"]) } }
      : { basis: single, ...proportions(age[single]) };
    const canCompare = !tenderException(stage, input.jurisdiction) && median !== undefined && median.n >= 10 && median.median >= 0
      && datedAmount.size === 1 && amount.size === 1;
    const currency = datedAmount.keys().next().value;
    const denominator = currency ? datedAmount.get(currency) ?? 0 : 0;
    return {
      stage: stage.name, order: stage.order, count: group.length, daysInStage,
      amount: [...amount].sort(([a], [b]) => ordered(a, b)).map(([currency, value]) => ({ currency, amount: value })),
      blankAmountCount: group.filter(row => row.deal.amount === "blank").length,
      enteredInWindow: entrances.get(stage.name)?.size ?? 0, exitedInWindow: departures.get(stage.name)?.size ?? 0,
      bottleneckAmountShare: canCompare && currency && denominator > 0 ? (slowAmount.get(currency) ?? 0) / denominator : null,
    };
  });
}

export function conversion(stages: Stage[], records: Opportunity[], closed: Closed[], openCount: number) {
  const transitions = stages.slice(0, -1).map((stage, index) => {
    const next = stages[index + 1]!;
    const cohort = closed.flatMap(row => {
      const entered = row.stageHistory.find(entry => entry.stage === stage.name);
      if (!entered) return [];
      const indexAfter = row.stageHistory.indexOf(entered);
      const later = row.stageHistory.slice(indexAfter + 1).find(entry => entry.stage === next.name && utcTime(entry.enteredAt) >= utcTime(entered.enteredAt));
      return [later ? daysBetween(entered.enteredAt, later.enteredAt) : null];
    });
    const successes = cohort.filter(value => value !== null);
    const enough = cohort.length >= 20;
    return { from: stage.name, to: next.name, rate: enough ? successes.length / cohort.length : null, sampleSize: cohort.length,
      medianDays: enough ? percentile(successes, .5) : null, status: enough ? "ok" : "insufficient-history" };
  });
  const wins = closed.filter(row => row.outcome === "won");
  const inferredCurrencies = new Map(records.map(row => [row.opportunityId, row.currency]));
  const wonAmounts = wins.flatMap(row => row.amount !== null ? [{ amount: row.amount, currency: row.currency ?? inferredCurrencies.get(row.opportunityId) }] : []);
  const currencies = new Set(wonAmounts.map(item => item.currency));
  const currency = currencies.size === 1 ? currencies.values().next().value : undefined;
  const averageAmount = currency && wonAmounts.length === wins.length ? average(wonAmounts.map(item => item.amount)) : null;
  const cycles = wins.flatMap(row => row.stageHistory[0] ? [daysBetween(row.stageHistory[0].enteredAt, row.closedAt)] : []);
  const avgCycleDays = cycles.length === wins.length ? average(cycles) : null;
  const winRate = closed.length ? wins.length / closed.length : null;
  return { transitions, velocity: {
    openCount, avgWonAmount: averageAmount !== null && currency ? { amount: averageAmount, currency } : null, winRate, avgCycleDays,
    perDay: averageAmount !== null && currency && winRate !== null && avgCycleDays !== null && avgCycleDays > 0
      ? { amount: openCount * averageAmount * winRate / avgCycleDays, currency } : null,
  } };
}

export function stageMoves(records: Opportunity[], prior: Map<string, SnapshotRow>, closedHistory: Closed[], window: S030Window) {
  const currently = new Map(records.map(row => [row.opportunityId, row]));
  const documented = new Map(closedHistory.filter(row => inWindow(row.closedAt, window)).map(row => [row.opportunityId, row.outcome]));
  const matrix = new Map<string, { from: string; to: string; count: number; amount: Money | null }>();
  const added: string[] = [];
  const closedWon = new Set<string>();
  const closedLost = new Set<string>();
  const missingFromSource: string[] = [];
  for (const row of records) {
    const previous = prior.get(row.opportunityId);
    if (!previous && row.status === "open") added.push(row.opportunityId);
    if (previous && previous.stage !== row.stage) {
      const key = JSON.stringify([previous.stage, row.stage, row.amount === null ? null : row.currency]);
      const group = matrix.get(key) ?? { from: previous.stage, to: row.stage, count: 0,
        amount: row.amount === null ? null : { currency: row.currency, amount: 0 } };
      group.count++;
      if (group.amount && row.amount !== null) group.amount.amount += row.amount;
      matrix.set(key, group);
    }
    const last = row.stageHistory?.at(-1);
    if (row.status !== "open" && (documented.has(row.opportunityId) || (last ? inWindow(last.enteredAt, window) : previous !== undefined))) {
      (row.status === "won" ? closedWon : closedLost).add(row.opportunityId);
    }
  }
  for (const id of prior.keys()) {
    if (currently.has(id)) continue;
    const closed = documented.get(id);
    if (!closed) missingFromSource.push(id);
    else (closed === "won" ? closedWon : closedLost).add(id);
  }
  return { matrix: [...matrix.values()], added, closedWon: [...closedWon], closedLost: [...closedLost], missingFromSource };
}
