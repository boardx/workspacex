"use strict";

function dependencyOrder(rows) {
  const visited = new Set();
  const path = [];
  const ordered = [];
  function visit(id) {
    if (path.includes(id)) throw new Error("CLOSE_PLAN_DEPENDENCY_CYCLE:" + [...path.slice(path.indexOf(id)), id].join(","));
    if (visited.has(id)) return;
    const row = rows.get(id);
    if (!row) throw new Error("INPUT_INVALID");
    path.push(id);
    for (const dependency of row.dependsOn) visit(dependency);
    path.pop();
    visited.add(id);
    ordered.push(row);
  }
  for (const id of rows.keys()) visit(id);
  return ordered;
}

function schedule(input) {
  const { asOf, targetSignDate, workingDates, steps } = input;
  const rows = new Map(steps.map(row => [row.rowId, row]));
  const evidence = new Set(input.completionEvidenceIds);
  if (input.syntheticOnly !== true || asOf > targetSignDate || rows.size !== steps.length ||
      evidence.size !== input.completionEvidenceIds.length ||
      workingDates.some((day, index) => day < asOf || (index > 0 && day <= workingDates[index - 1]))) {
    throw new Error("INPUT_INVALID");
  }
  const scheduled = new Map();
  for (const row of dependencyOrder(rows)) {
    if (new Set(row.dependsOn).size !== row.dependsOn.length ||
        (row.completionEvidenceId && !evidence.has(row.completionEvidenceId))) throw new Error("INPUT_INVALID");
    const complete = row.status === "reported-done" && row.completionEvidenceId !== null;
    const status = complete ? "done" : row.status === "reported-done" ? "done-unverified" : "open";
    const upstream = row.dependsOn.map(id => scheduled.get(id));
    let finishIndex = -1;
    let unresolved = null;
    if (!complete) {
      if (upstream.some(dep => dep.unresolved !== null)) unresolved = "upstream-unresolved";
      else if (row.durationDays === null) unresolved = "missing-duration";
      else {
        finishIndex = Math.max(-1, ...upstream.map(dep => dep.finishIndex)) + row.durationDays;
        if (finishIndex >= workingDates.length) unresolved = "calendar-exhausted";
      }
    }
    const earliestFinish = unresolved ? null : complete ? asOf : workingDates[finishIndex];
    scheduled.set(row.rowId, { rowId: row.rowId, responsibility: row.responsibility, earliestFinish, status, unresolved, finishIndex });
  }
  const values = [...scheduled.values()];
  const earliestSignDate = values.some(row => row.unresolved !== null) ? null
    : values.reduce((latest, row) => row.earliestFinish > latest ? row.earliestFinish : latest, asOf);
  return {
    mode: "synthetic-close-path-preflight", targetSignDate, earliestSignDate,
    feasibility: earliestSignDate === null ? "indeterminate" : earliestSignDate <= targetSignDate ? "feasible" : "infeasible",
    rows: steps.map(({ rowId }) => {
      const { finishIndex: _internal, ...row } = scheduled.get(rowId);
      return row;
    }),
    approvalGranted: false, crmChangeProposals: [],
  };
}

module.exports = { schedule };
