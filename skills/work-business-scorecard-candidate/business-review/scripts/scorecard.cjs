"use strict";

function assertDate(date) {
  const millis = Date.parse(date + "T00:00:00Z");
  if (!Number.isFinite(millis) || new Date(millis).toISOString().slice(0, 10) !== date) {
    throw new Error("INPUT_INVALID");
  }
}

function assertWindow({ start, end }) {
  assertDate(start);
  assertDate(end);
  if (start > end) throw new Error("INPUT_INVALID");
}

function scorecard(input) {
  const { period, commitments, actuals, materiality } = input;
  if (input.syntheticOnly !== true) throw new Error("INPUT_INVALID");
  assertWindow(period);
  const expected = new Set(commitments.map(item => item.commitmentId));
  if (expected.size !== commitments.length) throw new Error("INPUT_INVALID");

  const byCommitment = new Map();
  for (const actual of actuals) {
    assertWindow(actual.window);
    if (!expected.has(actual.commitmentId) || byCommitment.has(actual.commitmentId)) throw new Error("INPUT_INVALID");
    byCommitment.set(actual.commitmentId, actual);
  }

  const coverageGaps = [];
  const rows = commitments.map(target => {
    assertDate(target.targetSetAt);
    if (target.targetSetAt > period.start) throw new Error("INPUT_INVALID");
    for (const { revisedAt } of target.targetRevisions) {
      assertDate(revisedAt);
      if (revisedAt < period.start || revisedAt > period.end) throw new Error("INPUT_INVALID");
    }
    const observation = byCommitment.get(target.commitmentId);
    const row = {
      commitmentId: target.commitmentId,
      basis: "target",
      baseValue: target.targetValue,
      actual: observation?.value ?? null,
      targetRevisions: target.targetRevisions,
      evidenceRefIds: [...new Set([
        target.targetEvidenceRefId,
        ...target.targetRevisions.map(revision => revision.evidenceRefId),
        ...(observation ? [observation.evidenceRefId] : []),
      ])],
    };
    let incomparableReason;
    if (!observation || observation.value === null) {
      coverageGaps.push({ commitmentId: target.commitmentId, reason: "missing-actual" });
      incomparableReason = "no-actual";
    } else if (observation.metricRef !== target.metricRef || observation.definitionVersion !== target.definitionVersion) {
      incomparableReason = "definition-mismatch";
    } else if (observation.window.start !== period.start || observation.window.end !== period.end) {
      incomparableReason = "window-mismatch";
    }
    if (incomparableReason) {
      return { ...row, comparable: false, incomparableReason, absDelta: null, pctDelta: null, direction: "n/a", significance: "n/a" };
    }

    const delta = observation.value - target.targetValue;
    const pctDelta = target.targetValue === 0 ? null : delta * 100 / Math.abs(target.targetValue);
    const favorable = target.polarity === "higher-is-better" ? delta > 0 : delta < 0;
    const direction = delta === 0 ? "within-band" : favorable ? "favorable" : "unfavorable";
    let significance = "threshold-not-configured";
    if (materiality) {
      const exceeded = Math.abs(delta) > materiality.absThreshold ||
        (pctDelta !== null && Math.abs(pctDelta) > materiality.pctThreshold);
      significance = exceeded ? "significant" : "not-significant";
    }
    return { ...row, comparable: true, absDelta: delta, pctDelta, direction, significance };
  });

  return { mode: "synthetic-target-scorecard", period, scorecard: rows, coverageGaps };
}

module.exports = { scorecard };
