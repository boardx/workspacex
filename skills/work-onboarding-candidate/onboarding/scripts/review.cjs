"use strict";

const phasesInOrder = ["before-orientation", "orientation", "follow-up"];

function matchesPolicy(a, b) {
  return a.sourceId === b.sourceId && a.versionId === b.versionId && a.sha256 === b.sha256 && a.anchor === b.anchor;
}

function prepareOrientationMaterials(input) {
  if (input.syntheticOnly !== true) throw new Error("S133_SYNTHETIC_INPUT_REQUIRED");
  const { scope, policy, requirements, materials } = input;
  const expectedSlots = new Set(requirements.map(item => item.slot));
  if (expectedSlots.size !== requirements.length || new Set(materials.map(item => item.materialId)).size !== materials.length) {
    throw new Error("S133_DUPLICATE_SLOT_OR_MATERIAL");
  }

  let earlierPhaseHeld = false;
  const phases = [];
  for (const phase of phasesInOrder) {
    const checks = requirements.filter(item => item.phase === phase).map(requirement => {
      const supplied = materials.filter(material => material.slot === requirement.slot);
      const matched = supplied.filter(material => matchesPolicy(material.policy, policy));
      const staleMaterialIds = supplied.filter(material => !matchesPolicy(material.policy, policy)).map(material => material.materialId);
      const result = matched.length === 0 ? "missing-current-material" : matched.length > 1 ? "conflicting-materials"
        : matched[0].status === "pending-review" ? "pending-review" : requirement.stewardRef === null ? "steward-unknown" : "available-for-review";
      return { ...requirement, result, matched, staleMaterialIds };
    });
    if (!checks.length) continue;
    const held = checks.some(check => check.required && check.result !== "available-for-review");
    const state = earlierPhaseHeld ? "prior-phase-held" : held ? "materials-held" : "materials-ready-for-review";
    phases.push({ phase, state, checks });
    earlierPhaseHeld ||= held;
  }
  return {
    summary: "Review orientation materials, policy versions and unresolved steward assignments.",
    scope, policy, phases, unusedMaterialIds: materials.filter(material => !expectedSlots.has(material.slot)).map(material => material.materialId),
    assumptions: ["synthetic-orientation-program-only"], validation: "matched-policy-versions-and-material-slots",
    riskFlags: ["source-authority-unverified", "orientation-materials-only"],
    recommendation: "review-material-and-steward-gaps", humanReviewRequired: true,
  };
}

module.exports = { prepareOrientationMaterials };
