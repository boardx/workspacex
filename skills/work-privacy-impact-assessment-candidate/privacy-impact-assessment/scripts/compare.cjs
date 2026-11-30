"use strict";

function compare(input) {
  const { scope, checklist, inventory } = input;
  if (scope.assessmentId !== inventory.assessmentId) throw Error("S124_ASSESSMENT_MISMATCH");
  const purposes = new Map(checklist.purposes.map(item => [item.purposeId, item]));
  if (purposes.size !== checklist.purposes.length) throw Error("S124_DUPLICATE_PURPOSE");
  if (new Set(inventory.fields.map(item => item.entryId)).size !== inventory.fields.length) throw Error("S124_DUPLICATE_FIELD_ENTRY");

  const overlayMatches = scope.jurisdiction === checklist.jurisdiction;
  const matrix = overlayMatches ? inventory.fields.map(field => {
    const purpose = field.purposeId === null ? null : purposes.get(field.purposeId);
    const status = purpose === null ? "purpose-unverified"
      : !purpose ? "unknown-purpose"
      : !purpose.permittedCategories.includes(field.category) ? "outside-supplied-scope"
      : field.necessity === "unverified" ? "necessity-unverified"
      : field.necessity === "optional" && !purpose.allowOptional ? "optional-outside-supplied-scope"
      : "within-supplied-scope";
    return { field, status, purposeAnchor: purpose?.anchor ?? null };
  }) : [];
  const unknownFieldIds = matrix.filter(row =>
    ["purpose-unverified", "unknown-purpose", "necessity-unverified"].includes(row.status)).map(row => row.field.entryId);
  const outside = matrix.some(row => row.status === "outside-supplied-scope" || row.status === "optional-outside-supplied-scope");
  return {
    scope,
    summary: overlayMatches ? "pending-human-review" : "blocked-overlay",
    evidence: { inventory: inventory.source, checklist: checklist.source },
    matrix,
    assumptions: ["synthetic-field-metadata-only", "supplied-purpose-checklist-only"],
    unknownFieldIds,
    recommendedActions: [
      ...(!overlayMatches ? ["select-matching-checklist"] : []),
      ...(unknownFieldIds.length ? ["confirm-purpose-and-necessity"] : []),
      ...(outside ? ["review-fields-outside-scope"] : []),
    ],
    validation: { overlayMatches, allFieldsEvaluable: overlayMatches && unknownFieldIds.length === 0 },
    humanDecisionRequired: true,
  };
}

module.exports = { compare };
