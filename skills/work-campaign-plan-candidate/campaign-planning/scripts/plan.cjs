"use strict";

function plan(input) {
  const phases = new Map(input.phases.map(phase => [phase.id, phase]));
  if (phases.size !== input.phases.length) throw Error("Duplicate campaign phase");
  const windows = new Map();
  const active = new Set();
  function calculate(id) {
    if (windows.has(id)) return windows.get(id);
    if (active.has(id)) throw Error("Cyclic phase dependency");
    const phase = phases.get(id);
    if (!phase) throw Error("Unknown phase dependency");
    active.add(id);
    const startDay = Math.max(0, ...phase.dependsOn.map(parent => calculate(parent).endDayExclusive));
    const window = { id, startDay, endDayExclusive: startDay + phase.durationDays };
    windows.set(id, window);
    active.delete(id);
    return window;
  }

  const phaseWindows = input.phases.map(phase => calculate(phase.id));
  const totalDays = Math.max(...phaseWindows.map(window => window.endDayExclusive));
  const missingCosts = input.phases.filter(phase => phase.estimatedCostMinor === null).map(phase => phase.id);
  const knownCostMinor = input.phases.reduce((total, phase) => total + (phase.estimatedCostMinor ?? 0), 0);
  const exceedsBudget = knownCostMinor > input.budgetMinor;
  const exceedsTargetDays = totalDays > input.targetDays;
  let status = "ready-for-review";
  if (missingCosts.length) status = "needs-cost-input";
  if (exceedsBudget || exceedsTargetDays) status = "needs-revision";
  return { phaseWindows, totalDays, knownCostMinor, status, missingCosts, exceedsBudget, exceedsTargetDays, humanReviewRequired: true };
}

module.exports = { plan };
