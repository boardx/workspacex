"use strict";

function exactSource(expected, actual) {
  return expected.documentId === actual.documentId && expected.versionId === actual.versionId &&
    expected.sha256 === actual.sha256 && expected.anchor === actual.anchor;
}

function assembleDescription(input) {
  if (input.syntheticOnly !== true) throw new Error("S128_SYNTHETIC_INPUT_REQUIRED");
  const { roleDraftId, sections, excerpts } = input;
  const registered = new Set(sections.map(row => row.section));
  if (registered.size !== sections.length || !registered.has("purpose") || !registered.has("responsibilities")) {
    throw new Error("S128_INVALID_SECTION_PLAN");
  }
  if (excerpts.some(row => row.roleDraftId !== roleDraftId || !registered.has(row.section))) {
    throw new Error("S128_DRAFT_SCOPE_MISMATCH");
  }
  const order = ["purpose", "responsibilities", "team-context", "process-overview"];
  const draftSections = [...sections].sort((left, right) => order.indexOf(left.section) - order.indexOf(right.section)).map(plan => {
    const rows = excerpts.filter(row => row.section === plan.section);
    const matching = rows.filter(row => exactSource(plan.source, row.source));
    const texts = new Set(matching.map(row => row.text).filter(text => text.trim()));
    let status = rows.length && !matching.length ? "source-mismatch" : "missing";
    if (texts.size > 1) status = "conflicting-text";
    if (texts.size === 1) status = "draft-text";
    return { ...plan, status, text: status === "draft-text" ? [...texts][0] : null };
  });
  return {
    summary: "Review the assembled synthetic role document and missing sections.",
    roleDraftId, sections: draftSections,
    status: draftSections.every(row => row.status === "draft-text") ? "ready-for-internal-review" : "incomplete-draft",
    validation: "checked-document-scope-and-exact-section-coordinates",
    assumptions: ["synthetic-role-document-only"], riskFlags: ["human-description-review-required"],
    recommendation: "review-draft-and-supply-unresolved-sections", humanReviewRequired: true,
  };
}
module.exports = { assembleDescription };
