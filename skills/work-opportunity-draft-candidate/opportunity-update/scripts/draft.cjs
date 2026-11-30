"use strict";

function validValue(field, value) {
  if (field === "nextStep") return value.trim().length > 0;
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(value)) return false;
  const time = Date.parse(value + "T00:00:00Z");
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
}

function classify(field, before, proposals) {
  if (proposals.some(item => !validValue(field, item.to))) return "invalid-value";
  if (proposals.some(item => item.proposedFrom !== undefined && item.proposedFrom !== before)) return "stale-proposal";
  if (new Set(proposals.map(item => item.to)).size > 1) return "conflict";
  if (proposals[0].to === before) return "no-op";
  return "field-not-writable";
}

function draft(input) {
  if (input.syntheticOnly !== true || input.baselineSource !== "caller-supplied" ||
      new Set(input.proposals.map(item => item.proposalId)).size !== input.proposals.length) {
    throw new Error("INPUT_INVALID");
  }
  const fields = [];
  for (const field of ["closeDate", "nextStep"]) {
    const before = input.baseline[field];
    if (before !== null && !validValue(field, before)) throw new Error("INPUT_INVALID");
    const proposals = input.proposals.filter(item => item.field === field);
    if (!proposals.length) continue;
    fields.push({
      field, before, proposals, status: classify(field, before, proposals),
      approval: { requires: "per-field", unattendedAllowed: false },
    });
  }
  return {
    mode: "offline-draft", opportunityRef: input.opportunityRef, baselineSource: "caller-supplied",
    fields, writableCount: 0, effectState: "proposed-not-applied",
  };
}

module.exports = { draft };
