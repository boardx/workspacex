"use strict";

function compareDeclaration(sources, read) {
  const alternatives = new Map();
  for (const source of sources) {
    const value = read(source);
    if (value === null) continue;
    const key = JSON.stringify(value);
    const previous = alternatives.get(key);
    if (previous) {
      previous.evidence.push(source.evidence);
    } else {
      alternatives.set(key, { value, evidence: [source.evidence] });
    }
  }

  const values = [...alternatives.values()];
  const status = values.length === 0 ? "unknown" : values.length === 1 ? "declared" : "conflicting";
  return { status, alternatives: values };
}

function extractDataContext(input) {
  if (input.syntheticOnly !== true) throw new Error("S165_SYNTHETIC_INPUT_REQUIRED");

  const { scope, sources, requestedFields } = input;
  if (new Set(requestedFields).size !== requestedFields.length) throw new Error("S165_DUPLICATE_REQUESTED_FIELD");
  const sourceIds = new Set();
  for (const source of sources) {
    if (source.scope.projectId !== scope.projectId || source.scope.datasetId !== scope.datasetId) {
      throw new Error("S165_SOURCE_SCOPE_MISMATCH");
    }
    if (sourceIds.has(source.evidence.sourceId)) throw new Error("S165_REPEATED_SOURCE");
    sourceIds.add(source.evidence.sourceId);
    if (new Set(source.fields.map(field => field.key)).size !== source.fields.length) {
      throw new Error("S165_DUPLICATE_SOURCE_FIELD");
    }
  }

  const orderedSources = [...sources].sort((a, b) => a.evidence.sourceId < b.evidence.sourceId ? -1 : 1);
  const rowGrain = compareDeclaration(orderedSources, source => source.rowGrain);
  const timeBasis = compareDeclaration(orderedSources, source => source.timeBasis);
  const fields = requestedFields.map(key => ({
    key,
    definition: compareDeclaration(orderedSources, source => {
      const field = source.fields.find(item => item.key === key);
      return field ? { kind: field.kind, unit: field.unit, nullable: field.nullable } : null;
    }),
  }));

  const claims = [rowGrain, timeBasis, ...fields.map(field => field.definition)];
  const conflicting = claims.some(claim => claim.status === "conflicting");
  const missing = claims.some(claim => claim.status === "unknown") ||
    fields.some(field => field.definition.alternatives.some(({ value }) =>
      value.nullable === null || (["integer", "decimal"].includes(value.kind) && value.unit === null)));
  const status = conflicting ? "conflicting-evidence" : missing ? "needs-evidence" : "pending-review";
  const summary = conflicting ? "Resolve conflicting declarations before using the context."
    : missing ? "Supply missing metadata before using the context." : "Declared data context is ready for human review.";

  return {
    scope, summary, status,
    sourceRefs: orderedSources.map(source => source.evidence),
    artifact: { rowGrain, timeBasis, fields },
    validation: "declared-metadata-compared",
    assumptions: ["synthetic-metadata-only"],
    riskFlags: ["source-authority-unverified"],
    recommendedAction: conflicting ? "resolve-source-conflict" : missing ? "add-missing-metadata" : "review-context",
    humanReviewRequired: true,
  };
}

module.exports = { extractDataContext };
