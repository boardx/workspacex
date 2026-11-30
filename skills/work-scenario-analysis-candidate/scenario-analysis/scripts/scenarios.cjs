"use strict";

const isDate = value => {
  const timestamp = Date.parse(value + "T00:00:00Z");
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === value;
};
const fail = code => ({ ok: false, error: { code } });

function scenarios(input) {
  const { baseline, axes, horizonUntil } = input;
  if (input.syntheticOnly !== true || !isDate(horizonUntil) || !isDate(baseline.asOf) ||
      horizonUntil <= baseline.asOf || axes.length !== 2 || axes[0].driverId === axes[1].driverId ||
      axes.some(axis => axis.values.length !== 2 || axis.values[0].valueId === axis.values[1].valueId)) {
    return fail("E_INVALID_INPUT");
  }
  if (input.independentAxes !== true) return fail("E_AXES_NOT_INDEPENDENT");
  if (axes.some(axis => axis.impact < 3 || axis.uncertainty < 3)) return fail("E_INSUFFICIENT_UNCERTAINTY");

  const output = axes[0].values.flatMap(left => axes[1].values.map(right => {
    const result = baseline.value + left.delta + right.delta;
    return {
      assignment: [{ driverId: axes[0].driverId, valueId: left.valueId }, { driverId: axes[1].driverId, valueId: right.valueId }],
      metric: { metricId: baseline.metricId, unit: baseline.unit, baseline: baseline.value, deltas: [left.delta, right.delta], result },
      signposts: [left.signpost, right.signpost],
      isDownside: baseline.direction === "higher-better" ? result < baseline.value : result > baseline.value,
      probability: null,
    };
  }));
  const warnings = ["W_PROBABILITY_OMITTED"];
  if (!output.some(scenario => scenario.isDownside)) warnings.push("W_NO_DOWNSIDE");
  return {
    ok: true, scope: "two-axis-provisional", method: "axes-2x2", focalQuestion: input.focalQuestion,
    decisionObject: input.decisionObject, horizonUntil, source: input.source, scenarios: output, warnings,
  };
}

module.exports = { scenarios };
