"use strict";

function check(input) {
  if (new Set(input.groups.map(row => row.id)).size !== input.groups.length) throw Error("Duplicate portfolio group");
  const totalMinor = input.groups.some(row => row.valueMinor === null)
    ? null
    : input.groups.reduce((sum, row) => sum + row.valueMinor, 0);
  const groups = input.groups.map(({ id, valueMinor, comparisonCeilingBps }) => {
    if (totalMinor === null) return { id, weightBps: null, status: "incomplete-snapshot" };
    if (totalMinor === 0) return { id, weightBps: null, status: "zero-total" };
    const scaled = valueMinor * 10_000;
    const status = scaled > totalMinor * comparisonCeilingBps ? "above-input-ceiling" : "within-input-ceiling";
    return { id, weightBps: scaled / totalMinor, status };
  });
  return { snapshot: input.snapshot, totalMinor, groups, humanReviewRequired: true };
}

module.exports = { check };
