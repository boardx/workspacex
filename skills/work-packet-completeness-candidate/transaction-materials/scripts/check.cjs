"use strict";

function check(input) {
  const declared = new Set(input.required.map(row => row.slot));
  if (declared.size !== input.required.length || input.materials.some(row => !declared.has(row.slot))) {
    throw Error("Duplicate required slot or undeclared material slot");
  }
  const findings = input.required.map(row => {
    const materials = input.materials.filter(material => material.slot === row.slot);
    const current = materials.filter(material => material.revision === row.currentRevision);
    const evidenceRefs = [...new Set(current.map(material => material.evidenceRef).filter(ref => ref !== null))];
    let status = materials.length ? "stale" : "missing";
    if (current.length) status = "uncited";
    if (evidenceRefs.length === 1) status = "present";
    if (evidenceRefs.length > 1) status = "conflicting";
    return { ...row, evidenceRefs, status };
  });
  return { findings, humanReviewRequired: true };
}

module.exports = { check };
