"use strict";

function monthIndex(period) {
  const match = /^(20[0-9]{2}|2100)-(0[1-9]|1[0-2])$/.exec(period);
  if (!match) throw new Error("S168_INVALID_MONTH");
  return Number(match[1]) * 12 + Number(match[2]) - 1;
}

function monthLabel(index) {
  return `${Math.floor(index / 12)}-${String(index % 12 + 1).padStart(2, "0")}`;
}

function alignTrend(input) {
  if (input.syntheticOnly !== true) throw new Error("S168_SYNTHETIC_INPUT_REQUIRED");
  const { projectId, series, window, monthly, definitionBreaks } = input;
  const from = monthIndex(window.from);
  const to = monthIndex(window.to);
  if (from > to || to - from >= 120) throw new Error("S168_INVALID_WINDOW");
  const isInWindow = index => index >= from && index <= to;

  const values = new Map();
  for (const { period, value } of monthly) {
    const index = monthIndex(period);
    if (!isInWindow(index)) throw new Error("S168_OBSERVATION_OUTSIDE_WINDOW");
    if (values.has(index)) throw new Error("S168_DUPLICATE_PERIOD");
    values.set(index, value);
  }
  const breaks = new Map();
  for (const item of definitionBreaks) {
    const index = monthIndex(item.effectiveFrom);
    if (!isInWindow(index)) throw new Error("S168_BREAK_OUTSIDE_WINDOW");
    if (breaks.has(index)) throw new Error("S168_DUPLICATE_BREAK");
    breaks.set(index, item);
  }

  const missing = [];
  for (let index = from; index <= to; index++) {
    if (values.get(index) == null) missing.push(index);
  }
  const expected = to - from + 1;
  const segmentFrom = Math.max(from, ...breaks.keys());
  const segmentMissing = missing.filter(index => index >= segmentFrom);
  const segmentLength = to - segmentFrom + 1;
  const comparisons = [];
  let preparationStatus = "comparisons-prepared";
  if (segmentLength < 24) {
    preparationStatus = "insufficient-length";
  } else if (segmentMissing.length * 5 > segmentLength) {
    preparationStatus = "too-many-missing";
  } else {
    for (let index = segmentFrom + 12; index <= to; index++) {
      const current = values.get(index);
      const prior = values.get(index - 12);
      if (current == null || prior == null) continue;
      comparisons.push({
        period: monthLabel(index), priorYearPeriod: monthLabel(index - 12),
        currentValue: current, priorYearValue: prior, delta: current - prior,
      });
    }
  }

  return {
    projectId, series,
    observations: { ...window, observedPeriods: expected - missing.length, missingPeriods: missing.map(monthLabel) },
    comparableSegment: {
      from: monthLabel(segmentFrom), to: window.to, missingPeriods: segmentMissing.map(monthLabel), expectedPeriods: segmentLength,
    },
    definitionBreaks: [...breaks.entries()].sort(([left], [right]) => left - right).map(([, item]) => item),
    seasonalMethod: comparisons.length ? "yoy-only" : "none",
    comparisons, preparationStatus, persistence: "indeterminate", allowedAssertion: "omit",
    trendTest: { notRun: "inference-not-implemented" },
    sourceAuthorityVerified: false,
  };
}

module.exports = { alignTrend };
