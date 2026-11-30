"use strict";

function reconcile(input) {
  if (new Set(input.rows.map(row => row.id)).size !== input.rows.length) throw Error("Duplicate aggregate group");
  const rowIssues = [];
  for (const row of input.rows) {
    const issues = [];
    if (row.period !== input.period || row.currency !== input.currency) issues.push("basis-mismatch");
    if (row.count === null) issues.push("missing-count");
    if (row.totalMinor === null) issues.push("missing-total");
    if (row.count === 0 && row.totalMinor > 0) issues.push("nonzero-total-with-no-count");
    if (issues.length) rowIssues.push({ id: row.id, issues });
  }
  const complete = rowIssues.length === 0;
  const expectedCount = complete ? input.rows.reduce((sum, row) => sum + row.count, 0) : null;
  const expectedTotalMinor = complete ? input.rows.reduce((sum, row) => sum + row.totalMinor, 0) : null;
  let status = "needs-review";
  if (complete && input.reportedCount !== null && input.reportedTotalMinor !== null) {
    status = expectedCount === input.reportedCount && expectedTotalMinor === input.reportedTotalMinor
      ? "matches-reported" : "discrepancy";
  }
  return { rowIssues, expectedCount, expectedTotalMinor, status, humanReviewRequired: true };
}

module.exports = { reconcile };
