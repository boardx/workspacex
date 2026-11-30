"use strict";

const horizons = ["now", "next", "later"];

function orderByDependency(items) {
  const visited = new Set();
  const stack = [];
  const pending = new Set();
  const ordered = [];

  function visit(id) {
    if (pending.has(id)) throw new Error("DEPENDENCY_CYCLE:" + [...stack.slice(stack.indexOf(id)), id].join(","));
    if (visited.has(id)) return;
    const item = items.get(id);
    if (!item) throw new Error("INPUT_INVALID");
    pending.add(id);
    stack.push(id);
    for (const dependency of item.dependencies) visit(dependency.itemId);
    stack.pop();
    pending.delete(id);
    visited.add(id);
    ordered.push(item);
  }

  for (const id of items.keys()) visit(id);
  return ordered;
}

function preflight(input) {
  const outcomes = new Set(input.outcomeIds);
  const items = new Map(input.items.map(item => [item.itemId, item]));
  if (input.syntheticOnly !== true || items.size !== input.items.length || outcomes.size !== input.outcomeIds.length) {
    throw new Error("INPUT_INVALID");
  }
  for (const item of items.values()) {
    if ((item.outcomeId !== null && !outcomes.has(item.outcomeId)) ||
        new Set(item.dependencies.map(dep => dep.itemId)).size !== item.dependencies.length) throw new Error("INPUT_INVALID");
  }

  const placements = new Map();
  const adjustments = [];
  for (const item of orderByDependency(items)) {
    const { itemId, outcomeId, requestedHorizon } = item;
    const unanchored = outcomeId === null;
    const initial = unanchored ? "later" : requestedHorizon;
    const dependencyHorizon = item.dependencies.map(dep => placements.get(dep.itemId).effectiveHorizon);
    const latest = Math.max(horizons.indexOf(initial), ...dependencyHorizon.map(horizon => horizons.indexOf(horizon)));
    const effectiveHorizon = horizons[latest];
    if (requestedHorizon !== initial) {
      adjustments.push({ itemId, from: requestedHorizon, to: initial, reason: "unanchored-outcome", dependencyIds: [] });
    }
    if (initial !== effectiveHorizon) {
      const dependencyIds = item.dependencies.filter(dep => placements.get(dep.itemId).effectiveHorizon === effectiveHorizon)
        .map(dep => dep.itemId);
      adjustments.push({ itemId, from: initial, to: effectiveHorizon, reason: "dependency-later", dependencyIds });
    }
    const waitingForAcknowledgement = effectiveHorizon === "now"
      ? item.dependencies.filter(dep => (dep.type === "team" || dep.type === "external") && !dep.acknowledged)
        .map(dep => dep.itemId)
      : [];
    placements.set(itemId, { itemId, outcomeId, requestedHorizon, effectiveHorizon, waitingForAcknowledgement });
  }

  return { mode: "synthetic-roadmap-dependency-preflight",
    placements: input.items.map(item => placements.get(item.itemId)), adjustments, planStatus: "not-committed" };
}

module.exports = { preflight };
