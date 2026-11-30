"use strict";

function check(input) {
  if (input.syntheticOnly !== true) throw new Error("S090_SYNTHETIC_INPUT_REQUIRED");
  const cells = new Map(input.inputs.map(cell => [cell.cellId, cell]));
  const outputs = new Set(input.checks.map(cell => cell.cellId));
  if (cells.size !== input.inputs.length || outputs.size !== input.checks.length ||
      [...outputs].some(id => cells.has(id))) throw new Error("S090_DUPLICATE_CELL");

  const checks = input.checks.map(({ cellId, terms, reported, evidenceRef }) => {
    if (terms.some(id => outputs.has(id))) throw new Error("S090_NESTED_FORMULA_UNSUPPORTED");
    const values = terms.map(id => cells.get(id));
    const unknownTerms = terms.filter((_, index) => values[index]?.value == null);
    const expected = unknownTerms.length ? null : values.reduce((sum, cell) => sum + cell.value, 0);
    return {
      cellId, status: expected === null || reported === null ? "unknown" : expected === reported ? "match" : "formula-mismatch",
      expected, reported, formulaEvidence: evidenceRef, inputEvidence: values.flatMap(cell => cell ? [cell.evidenceRef] : []),
      unknownTerms,
    };
  });
  return { scope: "linear-sum-audit", checks, requiresReview: true, sources: input.sources };
}

module.exports = { check };
