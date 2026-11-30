"use strict";

const canonicalInteger = /^(?:0|-?[1-9][0-9]{0,17})$/;
const coefficients = new Map([
  ["meters-to-millimeters", 1000n],
  ["seconds-to-milliseconds", 1000n],
  ["kilograms-to-grams", 1000n],
]);

function clean(original, rule) {
  if (original === null) return { proposed: null, state: "missing", reason: "explicit-null" };
  if (rule.operation === "trim-text") {
    if (typeof original !== "string") return { proposed: null, state: "rejected", reason: "expected-text" };
    const proposed = original.trim();
    if (!proposed) return { proposed: null, state: "missing", reason: "blank-text" };
    return { proposed, state: proposed === original ? "unchanged" : "transformed" };
  }
  if (typeof original !== "string" || !canonicalInteger.test(original)) {
    return { proposed: null, state: "rejected", reason: "expected-canonical-integer" };
  }
  const factor = coefficients.get(rule.unit);
  if (factor === undefined) throw Error("S159_UNKNOWN_CONVERSION");
  return { proposed: (BigInt(original) * factor).toString(), state: "transformed" };
}

function preview(input) {
  if (input.syntheticOnly !== true) throw Error("S159_SYNTHETIC_INPUT_REQUIRED");
  const rules = new Map(input.rules.map(rule => [rule.column, rule]));
  if (rules.size !== input.rules.length) throw Error("S159_DUPLICATE_RULE");
  const counts = { unchanged: 0, transformed: 0, missing: 0, rejected: 0 };
  const rowIds = new Set();
  const rows = input.rows.map(row => {
    if (rowIds.has(row.rowId)) throw Error("S159_DUPLICATE_ROW");
    rowIds.add(row.rowId);
    const columns = new Set();
    const cells = row.cells.map(cell => {
      if (columns.has(cell.column)) throw Error("S159_DUPLICATE_CELL");
      columns.add(cell.column);
      const rule = rules.get(cell.column);
      if (!rule) throw Error("S159_COLUMN_NOT_DECLARED");
      const result = clean(cell.value, rule);
      counts[result.state]++;
      return { ...rule, original: cell.value, ...result };
    });
    if (columns.size !== rules.size) throw Error("S159_MISSING_EXPLICIT_CELL");
    return { rowId: row.rowId, cells };
  });
  return { scope: "dataset-cleanup-preview", dataset: input.dataset, ruleset: input.ruleset, sources: input.sources, rows, counts, requiresHumanReview: true };
}

module.exports = { preview };
