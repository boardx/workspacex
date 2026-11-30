"use strict";

function measure(input) {
  if (input.syntheticOnly !== true || !input.processKey || !input.handoff?.fromLane ||
      !input.handoff.toLane || input.handoff.fromLane === input.handoff.toLane ||
      !Array.isArray(input.observations) || input.observations.length > 300) {
    throw new Error("Expected a synthetic cross-lane handoff");
  }

  const evidenceIds = new Set();
  const durations = input.observations.map(({ evidenceId, queuedAtMs, startedAtMs }) => {
    if (!evidenceId || evidenceIds.has(evidenceId) || !Number.isSafeInteger(queuedAtMs) ||
        !Number.isSafeInteger(startedAtMs) || queuedAtMs < 0 || startedAtMs < queuedAtMs) {
      throw new Error("Expected distinct evidence IDs and ordered timestamps");
    }
    evidenceIds.add(evidenceId);
    return startedAtMs - queuedAtMs;
  }).sort((a, b) => a - b);

  const sampleCount = durations.length;
  const percentile = fraction => durations[Math.ceil(sampleCount * fraction) - 1];
  const timing = sampleCount
    ? { basis: "measured", p50Ms: percentile(0.5), p90Ms: percentile(0.9), evidenceIds: [...evidenceIds], sampleCount }
    : { basis: "unknown" };

  return {
    scope: "handoff-wait-preview",
    processKey: input.processKey,
    wait: { kind: "wait", lane: input.handoff.toLane, timing },
    openQuestions: sampleCount ? [] : ["Collect paired queue-entry and next-step start timestamps."],
  };
}

module.exports = { measure };
