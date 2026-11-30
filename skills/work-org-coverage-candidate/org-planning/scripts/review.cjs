"use strict";

function review(input) {
  const units = new Set(input.units);
  const processes = new Set(input.processes);
  if (units.size !== input.units.length || processes.size !== input.processes.length ||
      input.responsibilities.some(row => !processes.has(row.process) || !units.has(row.unit))) {
    throw Error("Unknown or duplicate process or unit declarations");
  }
  const findings = input.processes.map(id => {
    const rows = input.responsibilities.filter(row => row.process === id);
    const evidencedUnits = role => [...new Set(rows.filter(row => row.role === role && row.evidenceRef !== null).map(row => row.unit))];
    const accountableUnits = evidencedUnits("accountable");
    const executionUnits = evidencedUnits("executor");
    const issues = [];
    if (!accountableUnits.length) issues.push("missing-accountable-unit");
    if (accountableUnits.length > 1) issues.push("multiple-accountable-units");
    if (!executionUnits.length) issues.push("missing-execution-unit");
    if (rows.some(row => row.evidenceRef === null)) issues.push("uncited-responsibility");
    return { id, accountableUnits, executionUnits, issues };
  });
  return { processes: findings, humanReviewRequired: true };
}

module.exports = { review };
