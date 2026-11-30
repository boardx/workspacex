"use strict";

function review(input) {
  if (new Set(input.rows.map(row => row.id)).size !== input.rows.length) throw Error("Duplicate record identity");
  const grouped = new Map();
  for (const row of input.rows) {
    const key = JSON.stringify([row.organizationKey, row.opportunityKey]);
    const group = grouped.get(key) ?? [];
    group.push(row.id);
    grouped.set(key, group);
  }
  const duplicateGroups = [...grouped.values()].filter(group => group.length > 1);
  const duplicates = new Set(duplicateGroups.flat());
  const rows = input.rows.map(row => {
    const issues = [];
    if (duplicates.has(row.id)) issues.push("duplicate-key");
    if (row.stage === "open") {
      if (row.amountMinor === null) issues.push("missing-open-amount");
      if (row.expectedCloseDay === null) issues.push("missing-close-day");
      else if (row.expectedCloseDay < input.asOfDay) issues.push("past-due");
    }
    let state = issues.length ? "usable-with-caveats" : "usable";
    if (duplicates.has(row.id)) state = "quarantine";
    return { id: row.id, issues, state };
  });
  return { rows, duplicateGroups, humanReviewRequired: true };
}

module.exports = { review };
