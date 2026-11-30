"use strict";

function screen(input) {
  if (input.syntheticOnly !== true || input.mode !== "diverge-only") throw new Error("INPUT_INVALID");

  const constraints = new Map(input.constraints.map(item => [item.constraintId, item.kind]));
  if (constraints.size !== input.constraints.length ||
      new Set(input.ideas.map(item => item.ideaId)).size !== input.ideas.length) throw new Error("INPUT_INVALID");

  const pool = [];
  const parked = [];
  const deferredSoftChecks = [];
  for (const { ideaId, text, conflictIds } of input.ideas) {
    const hard = [];
    const soft = [];
    if (new Set(conflictIds).size !== conflictIds.length) throw new Error("INPUT_INVALID");
    for (const constraintId of conflictIds) {
      const kind = constraints.get(constraintId);
      if (kind === "hard") hard.push(constraintId);
      else if (kind === "soft") soft.push(constraintId);
      else throw new Error("CONSTRAINT_UNRESOLVED");
    }
    if (hard.length) parked.push({ ideaId, reason: "hard-constraint", hardConstraintIds: hard });
    else {
      pool.push({ ideaId, text, grounding: "speculative" });
      if (soft.length) deferredSoftChecks.push({ ideaId, constraintIds: soft });
    }
  }
  return { mode: "diverge-only", pool, parked, deferredSoftChecks, shortlist: [] };
}

module.exports = { screen };
