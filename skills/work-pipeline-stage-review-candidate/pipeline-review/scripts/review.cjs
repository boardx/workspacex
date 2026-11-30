"use strict";

const dayMs = 86_400_000;

function date(value) {
  const time = Date.parse(value + "T00:00:00Z");
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== value) {
    throw new Error("INPUT_INVALID");
  }
  return time;
}

function indexed(values, key) {
  const entries = new Map(values.map((value, index) => [key(value), index]));
  if (entries.size !== values.length) throw new Error("INPUT_INVALID");
  return entries;
}

function movement(from, to, confirmedExit) {
  if (from === null) return ["insufficient-data", "start-stage-unknown"];
  if (from > to) return ["regressed", "stage-receded"];
  if (from === to) return ["steady", "stage-unchanged"];
  return confirmedExit ? ["advancing", "confirmed-exit"] : ["stalled", "stage-claim-unsupported"];
}

function review(input) {
  if (input.syntheticOnly !== true) throw new Error("INPUT_INVALID");
  const asOf = date(input.asOf);
  const freshFrom = asOf - (input.evidenceFreshDays ?? 90) * dayMs;
  const stageIndex = indexed(input.stages, item => item.id);
  const criterionIds = indexed(input.stages.flatMap(stage => stage.exitCriteria), id => id);
  indexed(input.opportunities, item => item.id);
  const opportunities = input.opportunities.map(({ id, startStage, currentStage, observations }) => {
    const from = startStage === null ? null : stageIndex.get(startStage);
    const to = stageIndex.get(currentStage);
    if (from === undefined || to === undefined) throw new Error("INPUT_INVALID");
    const observationIndex = indexed(observations, value => value.criterionId);
    for (const item of observations) {
      if (!criterionIds.has(item.criterionId) || (item.evidence && date(item.evidence.date) > asOf)) throw new Error("INPUT_INVALID");
    }

    const criteria = [];
    const evidenceGap = [];
    let confirmedExit = false;
    input.stages.slice(0, to + 1).forEach((stage, index) => {
      for (const criterionId of stage.exitCriteria) {
        const observation = observations[observationIndex.get(criterionId)];
        const evidence = observation?.evidence;
        const fresh = evidence && date(evidence.date) >= freshFrom;
        const state = fresh ? "confirmed" : observation?.valuePresent || evidence ? "assumed" : "unknown";
        criteria.push({ stageId: stage.id, criterionId, state, evidenceRef: evidence?.ref ?? null });
        if (index < to && state !== "confirmed") evidenceGap.push(criterionId);
        if (index < to && from !== null && index >= from && state === "confirmed") confirmedExit = true;
      }
    });

    const [outcome, movementBasis] = movement(from, to, confirmedExit);
    return { id, startStage, currentStage, movement: outcome, movementBasis, criteria, evidenceGap };
  });
  return { mode: "synthetic-stage-evidence", evidenceAuthority: "fixture-declared", opportunities };
}

module.exports = { review };
