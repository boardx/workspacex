"use strict";

function reviewTemplateSlots(input) {
  if (input.syntheticOnly !== true) throw new Error("S132_SYNTHETIC_INPUT_REQUIRED");
  const { expectedTemplate, inspectedTemplate, requiredSlots, observedBlankSlots } = input;
  const expectedBySlot = new Map(requiredSlots.map(row => [row.slot, row.section]));
  if (expectedBySlot.size !== requiredSlots.length) throw new Error("S132_AMBIGUOUS_TEMPLATE_STRUCTURE");
  const exact = expectedTemplate.id === inspectedTemplate.id && expectedTemplate.versionId === inspectedTemplate.versionId &&
    expectedTemplate.sha256 === inspectedTemplate.sha256;

  const slots = requiredSlots.map(row => {
    const observedSections = exact ? observedBlankSlots.filter(observation => observation.slot === row.slot)
      .map(observation => observation.section) : [];
    let status = "unverified";
    if (exact) {
      if (observedSections.length > 1) status = "repeated";
      else if (!observedSections.length) status = "missing";
      else status = observedSections[0] === row.section ? "exact-blank-slot" : "wrong-section";
    }
    return { ...row, status, observedSections };
  });
  const unexpectedSlots = exact ? observedBlankSlots.filter(row => !expectedBySlot.has(row.slot)) : [];
  const ready = !unexpectedSlots.length && slots.every(row => row.status === "exact-blank-slot");
  return {
    summary: "Review the version and administrative slot placement in the synthetic blank template.",
    expectedTemplate, inspectedTemplate, slots, unexpectedSlots,
    status: exact ? (ready ? "review-ready" : "repair-needed") : "template-coordinate-mismatch",
    validation: "checked-template-edition-and-blank-slot-placement",
    assumptions: ["synthetic-empty-document-only"], riskFlags: ["human-template-review-required"],
    recommendation: "review-blank-template-structure", humanReviewRequired: true,
  };
}
module.exports = { reviewTemplateSlots };
