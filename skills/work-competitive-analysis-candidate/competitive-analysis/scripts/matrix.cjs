"use strict";

const ttl = { pricing: 90, feature: 180, integration: 180, compliance: 365, positioning: 365 };
const sourceRank = ["hands-on-test", "regulatory-filing", "third-party-review", "customer-reported", "vendor-claim"];
const dayMs = 86_400_000;
const sameBasis = (left, right) => ["geography", "segment", "edition"].every(dimension => left[dimension] === right[dimension]);

function matrix(input) {
  const { competitors, capabilities, observations, comparisonBasis, source } = input;
  const competitorIds = new Set(competitors.map(item => item.competitorId));
  const featureIds = new Set(capabilities.map(item => item.featureId));
  if (input.syntheticOnly !== true || input.mode !== "landscape" ||
      competitors.filter(item => item.tier === "self").length !== 1 ||
      competitorIds.size !== competitors.length || featureIds.size !== capabilities.length ||
      new Set(observations.map(item => item.evidenceId)).size !== observations.length ||
      observations.some(item => !competitorIds.has(item.competitorId) || !featureIds.has(item.featureId) ||
        item.observedAt > comparisonBasis.asOf || (item.explicitUnsupported === true && item.position !== "no"))) {
    return { ok: false, error: "SCHEMA_INVARIANT_VIOLATED" };
  }

  const scoped = observations.filter(item => sameBasis(item.basis, comparisonBasis));
  const offScopeEvidenceIds = observations.filter(item => !sameBasis(item.basis, comparisonBasis)).map(item => item.evidenceId);
  const unknowns = [];
  const asOf = Date.parse(comparisonBasis.asOf);
  const rows = competitors.flatMap(({ competitorId }) => capabilities.map(({ featureId, attributeClass }) => {
    const usable = scoped.filter(item => item.competitorId === competitorId && item.featureId === featureId &&
      item.position !== "silent" &&
      (item.position !== "no" || item.sourceClass !== "vendor-claim" || item.explicitUnsupported === true));
    const current = usable.filter(item => (asOf - Date.parse(item.observedAt)) / dayMs <= ttl[attributeClass]);
    const selected = current.length ? current : usable;
    const states = new Set(selected.map(item => item.position));
    const status = states.size === 1 ? selected[0].position : "unknown";
    if (status === "unknown") {
      unknowns.push({
        competitorId, featureId,
        evidenceNeeded: states.size > 1 ? "resolve-conflicting-observations" : "explicit-in-scope-observation",
      });
    }
    return {
      competitorId, featureId, status, evidenceIds: selected.map(item => item.evidenceId),
      stale: !current.length && usable.length > 0,
      strongestSourceClass: status === "unknown" ? null : sourceRank.find(kind => selected.some(row => row.sourceClass === kind)),
    };
  }));

  return {
    ok: true, mode: "landscape", scope: "bounded-evidence-matrix", status: "provisional",
    comparisonBasis, source, matrix: rows, unknowns, offScopeEvidenceIds,
  };
}

module.exports = { matrix };
