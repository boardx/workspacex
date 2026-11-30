"use strict";

const items = ["artifact-provenance", "validation-summary", "observability-plan", "recovery-plan", "handoff-owner"];

function checklist(input) {
  if (input.syntheticOnly !== true) throw Error("S178_SYNTHETIC_EVIDENCE_REQUIRED");
  const references = new Set();
  const byItem = new Map();
  for (const material of input.materials) {
    if (!items.includes(material.item)) throw Error("S178_UNKNOWN_EVIDENCE_ITEM");
    if (byItem.has(material.item) || references.has(material.evidenceSha256)) throw Error("S178_DUPLICATE_EVIDENCE");
    byItem.set(material.item, material);
    references.add(material.evidenceSha256);
  }
  const checks = items.map(item => {
    const evidence = byItem.get(item) ?? null;
    const status = !evidence ? "missing" : evidence.releaseSha256 !== input.releaseSha256 ? "stale-release" : evidence.state;
    return { item, status, evidence };
  });
  return {
    scope: "offline-synthetic-release-evidence", releaseId: input.releaseId, releaseSha256: input.releaseSha256,
    checklist: checks, sources: input.sources,
    reviewState: checks.every(check => check.status === "documented") ? "evidence-ready-for-review" : "needs-resolution",
    humanDecisionRequired: true,
  };
}

module.exports = { checklist };
