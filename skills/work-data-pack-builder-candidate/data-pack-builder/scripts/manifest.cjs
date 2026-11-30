"use strict";

const { createHash } = require("node:crypto");
const toKey = ({ artifactId, versionId }) => JSON.stringify([artifactId, versionId]);

function buildManifest(input) {
  const requestedKeys = new Set(input.requested.map(toKey));
  if (requestedKeys.size !== input.requested.length) throw Error("S102_DUPLICATE_REQUESTED_REF");

  const suppliedByKey = new Map();
  const suppliedArtifacts = new Set();
  for (const item of input.supplied) {
    const key = toKey(item);
    suppliedArtifacts.add(item.artifactId);
    suppliedByKey.set(key, suppliedByKey.has(key) ? null : item);
  }

  const evidence = input.requested.map(ref => {
    const item = suppliedByKey.get(toKey(ref));
    if (item === null) return { ref, state: "ambiguous", observedSizeBytes: null };
    if (!item) return {
      ref, state: suppliedArtifacts.has(ref.artifactId) ? "version-mismatch" : "missing", observedSizeBytes: null,
    };
    const bytes = Buffer.from(item.contentBase64, "base64");
    if (bytes.toString("base64") !== item.contentBase64) throw Error("S102_NONCANONICAL_SOURCE_BYTES");
    if (bytes.length !== ref.sizeBytes) return { ref, state: "size-mismatch", observedSizeBytes: bytes.length };
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    return { ref, state: sha256 === ref.sha256 ? "verified" : "digest-mismatch", observedSizeBytes: bytes.length };
  });
  const checks = evidence.filter(item => item.state === "verified");
  const verifiedBytes = checks.reduce((sum, { ref }) => sum + ref.sizeBytes, 0);
  const unknowns = evidence.filter(item => item.state !== "verified");
  const requiredVerified = !unknowns.some(({ ref }) => ref.required);
  const optionalVerified = !unknowns.some(({ ref }) => !ref.required);
  const withinBudget = verifiedBytes <= input.budgetBytes;
  const ready = requiredVerified && withinBudget;

  return {
    scope: input.scope,
    summary: ready ? "ready-for-review" : "blocked",
    manifest: {
      budgetBytes: input.budgetBytes,
      verifiedBytes,
      entries: ready ? checks.map(({ ref: { required, ...coordinate } }) => coordinate) : [],
    },
    evidence,
    assumptions: ["supplied-synthetic-bytes-only"],
    unknowns,
    recommendedActions: [
      ...(!requiredVerified ? ["resolve-required-source"] : []),
      ...(!optionalVerified ? ["resolve-optional-source"] : []),
      ...(!withinBudget ? ["reduce-pack-size"] : []),
    ],
    validation: { requiredVerified, withinBudget },
    riskFlags: [
      ...(!requiredVerified ? ["unverified-required-source"] : []),
      ...(!optionalVerified ? ["unverified-optional-source"] : []),
      ...(!withinBudget ? ["over-budget"] : []),
    ],
    humanDecisionRequired: true,
  };
}

module.exports = { buildManifest };
