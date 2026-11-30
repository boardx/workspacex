"use strict";

function exactSource(expected, actual) {
  return expected.documentId === actual.documentId && expected.versionId === actual.versionId &&
    expected.sha256 === actual.sha256 && expected.anchor === actual.anchor;
}

function reviewInterviewFormat(input) {
  if (input.syntheticOnly !== true) throw new Error("S130_SYNTHETIC_INPUT_REQUIRED");
  const { formatId, referenceBudgetMinutes, segments, materials } = input;
  const phases = new Set(segments.map(segment => segment.phase));
  if (phases.size !== segments.length || !phases.has("candidate-questions")) throw new Error("S130_INVALID_FORMAT");
  if (materials.some(material => material.formatId !== formatId || !phases.has(material.phase))) {
    throw new Error("S130_MATERIAL_SCOPE_MISMATCH");
  }

  const ordered = ["welcome", "format-outline", "shared-materials", "candidate-questions"];
  const rows = [...segments].sort((left, right) => ordered.indexOf(left.phase) - ordered.indexOf(right.phase)).map(segment => {
    const rowsForPhase = materials.filter(material => material.phase === segment.phase);
    let materialStatus = "reference-missing";
    if (rowsForPhase.length) materialStatus = "reference-mismatch";
    if (rowsForPhase.some(receipt => exactSource(segment.reference, receipt.source))) materialStatus = "exact-reference-present";
    return { ...segment, materialStatus,
      timeStatus: segment.plannedMinutes >= segment.minimumMinutes ? "meets-minimum" : "below-minimum" };
  });
  const totalPlannedMinutes = rows.reduce((total, segment) => total + segment.plannedMinutes, 0);
  const availableMinutes = referenceBudgetMinutes - totalPlannedMinutes;
  const held = availableMinutes < 0 || rows.some(row => row.materialStatus !== "exact-reference-present" || row.timeStatus !== "meets-minimum");

  return {
    summary: "Review the shared format minute budget and exact reference materials.",
    formatId, referenceBudgetMinutes, totalPlannedMinutes, availableMinutes, segments: rows,
    status: held ? "format-review-held" : "ready-for-format-review",
    validation: "checked-format-budget-and-document-coordinates",
    assumptions: ["synthetic-shared-format-only"], riskFlags: ["human-format-review-required"],
    recommendation: "review-shared-format-gaps", humanReviewRequired: true,
  };
}
module.exports = { reviewInterviewFormat };
