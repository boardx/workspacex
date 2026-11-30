"use strict";

const levels = { company: 0, division: 1, team: 2 };
const fail = error => ({ ok: false, error });

function check(input) {
  const { objectives, keyResults, cycle, config, source } = input;
  if (input.syntheticOnly !== true || input.mode !== "cycle-setup-check") return fail("OKR_INPUT_INVALID");
  if (cycle.start >= cycle.end) return fail("OKR_CYCLE_MISMATCH");
  const counts = config?.krPerObjective ?? { min: 2, max: 5 };
  const byId = new Map(objectives.map(item => [item.objectiveId, item]));
  if (counts.min > counts.max || byId.size !== objectives.length ||
      new Set(keyResults.map(item => item.krId)).size !== keyResults.length) return fail("OKR_INPUT_INVALID");

  const levelsCoverage = { company: 0, division: 0, team: 0 };
  const orphans = [];
  const edges = [];
  for (const item of objectives) {
    levelsCoverage[item.level]++;
    const parents = item.alignsTo ?? [];
    if (!parents.length && item.level !== "company") orphans.push(item.objectiveId);
    if (new Set(parents).size !== parents.length) return fail("OKR_INPUT_INVALID");
    for (const parentId of parents) {
      const parent = byId.get(parentId);
      if (!parent) return fail("OKR_INPUT_INVALID");
      if (levels[parent.level] >= levels[item.level]) return fail("OKR_ALIGNS_TO_LOWER_LEVEL");
      edges.push({ from: item.objectiveId, to: parentId });
    }
  }

  const countByObjective = new Map(objectives.map(item => [item.objectiveId, 0]));
  const krWithoutObjective = [];
  const definitionRequests = [];
  let outputCount = 0;
  const krQuality = keyResults.map(item => {
    const flags = [];
    if (!byId.has(item.objectiveId)) krWithoutObjective.push(item.krId);
    else countByObjective.set(item.objectiveId, countByObjective.get(item.objectiveId) + 1);
    if (item.baseline == null) {
      flags.push("no-baseline");
      definitionRequests.push({ krId: item.krId, need: "baseline" });
    }
    if (item.target == null) flags.push("no-target");
    if (!item.ownerRef) flags.push("no-owner");
    if (!item.metricRef) {
      flags.push("no-metric-source");
      definitionRequests.push({ krId: item.krId, need: "metric-definition" });
    }
    if (item.type === "output") {
      flags.push("output-type");
      outputCount++;
    }
    return { krId: item.krId, flags };
  });
  const outputShare = keyResults.length ? outputCount / keyResults.length : null;
  return {
    ok: true, mode: "cycle-setup-check", scope: "synthetic-structure-check", cycle, source,
    alignment: { orphans, edges, levelsCoverage }, krQuality,
    coverage: {
      objectivesWithoutKr: [...countByObjective].filter(([, count]) => count === 0).map(([id]) => id),
      krCountOutOfRange: [...countByObjective].filter(([, count]) => count < counts.min || count > counts.max).map(([id]) => id),
      krWithoutObjective,
      outputShare, outputShareAboveThreshold: outputShare === null ? null : outputShare > (config?.outputShareThreshold ?? 0.5),
    },
    definitionRequests,
  };
}

module.exports = { check };
