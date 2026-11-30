"use strict";

function summarize(fixture) {
  if (!fixture) return null;
  const rows = new Map(fixture.rows.map(item => [item.priorityId, item.quantity]));
  return { rows, total: fixture.rows.reduce((sum, item) => sum + item.quantity, 0) };
}

function share(allocation, id) {
  return allocation?.total ? (allocation.rows.get(id) ?? 0) / allocation.total : "not-visible";
}

function gap(budget, headcount, id, minimum) {
  if (!budget?.total || !headcount?.total || minimum === null) return "cannot-assess";
  const below = [budget, headcount].map(({ rows, total }) => (rows.get(id) ?? 0) * 10_000 < minimum * total);
  if (below.every(Boolean)) return "under-resourced";
  return below.some(Boolean) ? "cannot-assess" : "aligned";
}

function part(anchor) {
  return { state: anchor ? "present" : "missing", anchor };
}

function review(input) {
  const { strategy, source } = input;
  const budget = summarize(input.budget);
  const headcount = summarize(input.headcount);
  const ids = new Set(strategy.priorities.map(priority => priority.priorityId));
  if (input.syntheticOnly !== true || strategy.horizon.start >= strategy.horizon.end || ids.size !== strategy.priorities.length ||
      new Set(strategy.bets.map(bet => bet.betId)).size !== strategy.bets.length ||
      (budget && budget.rows.size !== input.budget.rows.length) ||
      (headcount && headcount.rows.size !== input.headcount.rows.length)) {
    return { ok: false, error: "STRATEGY_INPUT_INVALID" };
  }
  const { diagnosis, guidingPolicy, explicitTradeoffs, coherentActions } = strategy.kernel;
  const undeclared = [...new Set([...(budget?.rows.keys() ?? []), ...(headcount?.rows.keys() ?? [])])]
    .filter(id => !ids.has(id) && ((budget?.rows.get(id) ?? 0) > 0 || (headcount?.rows.get(id) ?? 0) > 0));
  return {
    ok: true, status: "draft", sensitivity: "exec-confidential", source, horizon: strategy.horizon,
    allocations: { ...(input.budget ? { budget: input.budget.source } : {}), ...(input.headcount ? { headcount: input.headcount.source } : {}) },
    kernel: {
      diagnosis: part(diagnosis),
      guidingPolicy: { ...part(guidingPolicy), state: guidingPolicy && !explicitTradeoffs.length ? "weak" : part(guidingPolicy).state, explicitTradeoffs },
      coherentActions: part(coherentActions),
    },
    statedVsRevealed: strategy.priorities.map(priority => ({
      ...priority, budgetShare: share(budget, priority.priorityId), headcountShare: share(headcount, priority.priorityId),
      gap: gap(budget, headcount, priority.priorityId, priority.minimumShareBps),
    })),
    undeclaredAllocation: undeclared.map(priorityId => ({ priorityId, budgetShare: share(budget, priorityId), headcountShare: share(headcount, priorityId) })),
    betHygiene: strategy.bets.map(({ betId, ...fields }) => ({ betId, missing: Object.keys(fields).filter(key => fields[key] === null) })),
    limitations: ["synthetic-input-only", "allocation-comparison-requires-two-visible-dimensions"],
  };
}

module.exports = { review };
