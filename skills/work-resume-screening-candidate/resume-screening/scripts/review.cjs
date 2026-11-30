"use strict";

function exactSource(expected, actual) {
  return expected.documentId === actual.documentId && expected.versionId === actual.versionId && expected.sha256 === actual.sha256;
}

function checkScreeningWorkflowPacket(input) {
  if (input.syntheticOnly !== true) throw new Error("S129_SYNTHETIC_INPUT_REQUIRED");
  const { packetId, expected, inspections } = input;
  const expectedMaterials = new Set(expected.map(row => row.material));
  if (expectedMaterials.size !== expected.length || !expected.some(row => row.required)) {
    throw new Error("S129_INVALID_PROCESS_PACKET");
  }
  if (inspections.some(row => row.packetId !== packetId || !expectedMaterials.has(row.material))) {
    throw new Error("S129_PACKET_SCOPE_MISMATCH");
  }

  const materials = expected.map(entry => {
    const observations = inspections.filter(row => row.material === entry.material);
    const exact = observations.filter(row => exactSource(entry.source, row.source));
    const states = new Set(exact.map(row => row.inspection));
    let status = observations.length ? "source-mismatch" : "unavailable";
    if (states.size > 1) status = "conflicting";
    if (states.size === 1) status = exact[0].inspection;
    return { ...entry, status, observations };
  });
  const held = materials.some(row => row.required && row.status !== "readable");
  return {
    summary: "Review generic workflow document coverage before a human process review.",
    packetId, materials, status: held ? "process-review-held" : "ready-for-process-review",
    assumptions: ["synthetic-workflow-document-metadata-only"],
    riskFlags: ["manual-process-review-required", "no-candidate-assessment"],
    validation: "matched-versioned-process-document-metadata",
    recommendation: "review-generic-workflow-materials", humanReviewRequired: true,
  };
}
module.exports = { checkScreeningWorkflowPacket };
