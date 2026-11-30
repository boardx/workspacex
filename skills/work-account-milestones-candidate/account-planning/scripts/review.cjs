"use strict";

function review(input) {
  const entries = new Map(input.milestones.map(row => [row.id, row]));
  if (entries.size !== input.milestones.length) throw Error("Duplicate milestone identity");
  const ancestors = new Map();
  const active = new Set();
  function dependencies(id) {
    if (ancestors.has(id)) return ancestors.get(id);
    if (active.has(id)) throw Error("Cyclic milestone dependency");
    const row = entries.get(id);
    if (!row) throw Error("Undeclared milestone dependency");
    active.add(id);
    const ids = new Set();
    for (const prerequisite of row.dependsOn) {
      ids.add(prerequisite);
      for (const ancestor of dependencies(prerequisite)) ids.add(ancestor);
    }
    active.delete(id);
    ancestors.set(id, ids);
    return ids;
  }
  const milestones = input.milestones.map(row => {
    const incompleteDependencies = [...dependencies(row.id)].filter(dep => !entries.get(dep).complete);
    let status = row.roleRef === null ? "missing-role" : "ready-for-review";
    if (row.complete) status = row.roleRef === null || incompleteDependencies.length ? "completion-conflict" : "complete";
    else if (incompleteDependencies.length) status = "blocked";
    return { id: row.id, status, incompleteDependencies };
  });
  return { milestones, humanReviewRequired: true };
}

module.exports = { review };
