"use strict";

const controls = require("./controls.json");
const id = /^[A-Za-z][A-Za-z0-9._-]{0,79}$(?![\s\S])/;
const digest = /^[a-f0-9]{64}$(?![\s\S])/;
const dispositions = new Set(["recorded", "gap", "not-assessed"]);

function fields(value, keys) {
  return value !== null && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

function date(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.length !== 10) return false;
  const iso = new Date(value + "T00:00:00.000Z");
  return !Number.isNaN(iso.valueOf()) && iso.toISOString().startsWith(value + "T");
}

function subject(value) {
  return typeof value.scopeId === "string" && id.test(value.scopeId) &&
    typeof value.revisionSha256 === "string" && digest.test(value.revisionSha256);
}

function checkedState(rows, target, asOf) {
  if (!rows.length) return ["missing-evidence", []];
  const localScope = rows.filter(row => row.scopeId === target.scopeId);
  if (!localScope.length) return ["scope-mismatch", []];
  const exact = localScope.filter(row => row.revisionSha256 === target.revisionSha256);
  if (!exact.length) return ["revision-mismatch", localScope];
  const current = exact.filter(row => row.observedOn <= asOf && asOf <= row.validThrough);
  if (!current.length) return ["outside-validity", exact];
  if (current.length !== 1) return ["multiple-current-attestations", current];
  const state = { recorded: "evidence-ready", gap: "reported-gap", "not-assessed": "not-assessed" };
  return [state[current[0].disposition], current];
}

function review(input) {
  if (!fields(input, ["syntheticOnly", "intent", "subject", "asOf", "attestations"]) ||
      input.syntheticOnly !== true || input.intent !== "review-attestation-readiness" ||
      !fields(input.subject, ["scopeId", "revisionSha256"]) || !subject(input.subject) || !date(input.asOf) ||
      !Array.isArray(input.attestations) || input.attestations.length > 24) {
    throw Error("S180_INPUT_INVALID");
  }
  const seen = new Set();
  for (const row of input.attestations) {
    if (!fields(row, ["control", "scopeId", "revisionSha256", "evidenceRef", "evidenceSha256", "observedOn", "validThrough", "disposition"]) ||
        !subject(row) || !controls.includes(row.control) || typeof row.evidenceRef !== "string" || !id.test(row.evidenceRef) ||
        typeof row.evidenceSha256 !== "string" || !digest.test(row.evidenceSha256) ||
        !date(row.observedOn) || !date(row.validThrough) || row.validThrough < row.observedOn || !dispositions.has(row.disposition)) {
      throw Error("S180_INPUT_INVALID");
    }
    if (seen.has(row.evidenceRef)) throw Error("S180_DUPLICATE_EVIDENCE_REFERENCE");
    seen.add(row.evidenceRef);
  }

  const checks = controls.map(control => {
    const [state, evidence] = checkedState(input.attestations.filter(row => row.control === control), input.subject, input.asOf);
    return { control, state, evidence: evidence.map(({ evidenceRef, evidenceSha256 }) => ({ evidenceRef, evidenceSha256 })) };
  });
  return {
    scope: "synthetic-defensive-attestation-checklist", subject: input.subject, asOf: input.asOf, checks,
    reviewState: checks.every(check => check.state === "evidence-ready") ? "evidence-ready-for-human-review" : "needs-resolution",
    humanDecisionRequired: true,
  };
}

module.exports = { review };
