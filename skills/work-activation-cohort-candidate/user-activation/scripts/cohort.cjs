"use strict";

const dayMs = 86_400_000;
function day(value) {
  const millis = Date.parse(value + "T00:00:00Z");
  if (!Number.isFinite(millis) || new Date(millis).toISOString().slice(0, 10) !== value) throw new Error("INPUT_INVALID");
  return millis / dayMs;
}

function coverage(input) {
  if (input.syntheticOnly !== true) throw new Error("INPUT_INVALID");
  if (!input.retention) throw new Error("RETENTION_DEFINITION_MISSING");
  const { retention, candidate, subjects, unit } = input;
  const taxonomy = new Set(input.eventTaxonomy);
  if (taxonomy.size !== input.eventTaxonomy.length || new Set(subjects.map(subject => subject.subjectId)).size !== subjects.length) {
    throw new Error("INPUT_INVALID");
  }
  if (!taxonomy.has(candidate.event) || !taxonomy.has(retention.event)) throw new Error("EVENT_NOT_IN_TAXONOMY");
  const cutoff = day(input.dataCutoff);
  let censored = 0;
  let activated = 0;
  for (const subject of subjects) {
    if (subject.unit !== unit) throw new Error("UNIT_MISMATCH");
    const began = day(subject.signUpDate);
    const activationEnd = began + candidate.windowDays;
    if (began > cutoff || new Set(subject.events.map(event => event.eventId)).size !== subject.events.length) throw new Error("INPUT_INVALID");
    let count = 0;
    for (const event of subject.events) {
      if (!taxonomy.has(event.kind)) throw new Error("EVENT_NOT_IN_TAXONOMY");
      const time = day(event.at);
      if (time < began || time > cutoff) throw new Error("INPUT_INVALID");
      if (event.kind === candidate.event && time < activationEnd) count++;
    }
    if (activationEnd + retention.horizonDays > cutoff) censored++;
    else if (count >= candidate.threshold) activated++;
  }
  const eligible = subjects.length - censored;
  return {
    mode: "synthetic-activation-coverage", unit,
    population: { observed: subjects.length, eligible, censored, activated },
    activationCoverage: eligible ? activated / eligible : null,
    topOfFunnelBiased: input.consentCoverage !== "complete",
    retentionEvaluated: false,
  };
}

module.exports = { coverage };
