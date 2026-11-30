"use strict";

const { createHash } = require("node:crypto");

const identifierPattern = /^[a-z][a-z0-9_]{0,47}$/;
function quoteIdentifier(value) {
  if (!identifierPattern.test(value)) throw new Error("S160_INVALID_IDENTIFIER");
  return `"${value}"`;
}

function planQuery(input) {
  if (input.syntheticOnly !== true) throw new Error("S160_SYNTHETIC_INPUT_REQUIRED");

  const { fixtureView, spec } = input;
  const { grain, measure, filters, timeWindow } = spec;
  const columns = new Map(fixtureView.columns.map(column => [column.name, column.kind]));
  if (columns.size !== fixtureView.columns.length) throw new Error("S160_DUPLICATE_SCHEMA_COLUMN");
  if (new Set(grain).size !== grain.length) throw new Error("S160_DUPLICATE_GRAIN");

  if (grain.some(name => ["measure_value", "zero_denominator"].includes(name))) {
    throw new Error("S160_RESERVED_OUTPUT_ALIAS");
  }

  const usedColumns = new Set();
  function column(name, kind) {
    if (columns.get(name) !== kind) throw new Error("S160_COLUMN_MISSING_OR_INCOMPATIBLE");
    usedColumns.add(name);
    return `"v".${quoteIdentifier(name)}`;
  }

  const from = Date.parse(timeWindow.from);
  const to = Date.parse(timeWindow.to);
  if (timeWindow.timezone !== "UTC" || !Number.isFinite(from) || !Number.isFinite(to) || from >= to ||
      new Date(from).toISOString() !== timeWindow.from || new Date(to).toISOString() !== timeWindow.to) {
    throw new Error("S160_INVALID_UTC_WINDOW");
  }

  const dimensions = grain.map(name => column(name, "group-label"));
  const time = column(timeWindow.field, "timestamp-with-zone");
  const predicates = [`${time} >= $1::timestamptz`, `${time} < $2::timestamptz`];
  const parameters = [timeWindow.from, timeWindow.to];
  for (const filter of filters) {
    const field = column(filter.field, "group-label");
    parameters.push(filter.equals);
    predicates.push(`${field} = $${parameters.length}`);
  }

  let aggregate = "COUNT(*)";
  const probeColumns = [];
  let probe = "";
  if (measure.kind === "sum") {
    aggregate = `SUM(${column(measure.field, "numeric-measure")})`;
  } else if (measure.kind === "ratio") {
    const numerator = column(measure.numerator, "numeric-measure");
    const denominator = column(measure.denominator, "numeric-measure");
    if (numerator === denominator) throw new Error("S160_IDENTICAL_RATIO_FIELDS");
    aggregate = `SUM(${numerator})::numeric / NULLIF(SUM(${denominator})::numeric, 0)`;
    probe = `, SUM(${denominator}) = 0 AS "zero_denominator"`;
    probeColumns.push("zero_denominator");
  } else if (measure.kind !== "count") {
    throw new Error("S160_UNSUPPORTED_MEASURE");
  }

  if (spec.expectedMaxRows > 100) {
    return { status: "needs-clarification", code: "RESULT_ROW_BUDGET_EXCEEDED",
      proposedAction: "choose-coarser-grain", sourceAuthorityVerified: false, toolCalls: 0 };
  }

  const dimensionList = dimensions.join(", ");
  const sql = `SELECT ${dimensionList}, ${aggregate} AS "measure_value"${probe}\n` +
    `FROM ${quoteIdentifier(fixtureView.name)} AS "v"\n` +
    `WHERE ${predicates.join(" AND ")}\n` +
    `GROUP BY ${dimensionList}\nORDER BY ${dimensionList}\nLIMIT 101`;

  return {
    status: "prepared-not-executed", dialect: "postgresql", sql,
    sqlSha256: createHash("sha256").update(sql).digest("hex"),
    parameters, schemaSnapshot: {
      fixtureView: fixtureView.name, snapshotSha256: fixtureView.snapshotSha256, usedColumns: [...usedColumns],
    },
    resultRowCap: 100, overflowSentinel: 101, probeColumns, sourceAuthorityVerified: false, toolCalls: 0,
  };
}

module.exports = { planQuery };
