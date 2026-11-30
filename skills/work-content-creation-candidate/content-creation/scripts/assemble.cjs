"use strict";

const headings = { overview: "Overview", process: "Process", checklist: "Checklist", limits: "Limits" };

function assembleContentDraft(input) {
  if (input.syntheticOnly !== true) throw new Error("S043_SYNTHETIC_INPUT_REQUIRED");
  const { scope, subjectLabel, outline, materials } = input;
  const requested = outline.flatMap(section => section.requiredPointIds);
  if (new Set(outline.map(section => section.sectionId)).size !== outline.length ||
      new Set(outline.map(section => section.role)).size !== outline.length ||
      new Set(requested).size !== requested.length ||
      new Set(materials.map(item => item.materialId)).size !== materials.length) throw new Error("S043_DUPLICATE_OUTLINE_OR_MATERIAL");

  const requestedIds = new Set(requested);
  const byPoint = new Map();
  const unusedMaterialIds = [];
  for (const item of materials) {
    if (!requestedIds.has(item.pointId)) {
      unusedMaterialIds.push(item.materialId);
      continue;
    }
    if (!item.excerpt.trim() ||
        item.sourceText.slice(item.offset, item.offset + item.excerpt.length) !== item.excerpt) {
      throw new Error("S043_EXCERPT_NOT_VERBATIM");
    }
    const group = byPoint.get(item.pointId) ?? [];
    group.push(item);
    byPoint.set(item.pointId, group);
  }

  const sections = outline.map(section => {
    const paragraphs = [];
    const coverage = section.requiredPointIds.map(pointId => {
      const group = byPoint.get(pointId) ?? [];
      const excerpts = new Set(group.map(item => item.excerpt));
      const state = !group.length ? "missing-evidence" : excerpts.size > 1 ? "conflicting-evidence" :
        group.some(item => item.state === "unresolved") ? "unresolved-evidence" : "ready";
      if (state === "ready") paragraphs.push(group[0].excerpt);
      return { pointId, state, provenance: group.map(({ materialId, source }) => ({ materialId, source })) };
    });
    return { ...section, heading: headings[section.role], coverage,
      paragraphs: coverage.every(point => point.state === "ready") ? paragraphs : null };
  });
  const ready = sections.filter(section => section.paragraphs !== null).length;
  return {
    summary: "Review the assembled sections and the coverage gaps in the declared outline.",
    scope, subjectLabel, sections, unusedMaterialIds,
    state: ready === sections.length ? "draft-for-review" : ready === 0 ? "evidence-needed" : "partial-draft-for-review",
    assumptions: ["synthetic-outline-and-literal-source-materials"],
    validation: "checked-outline-coverage-and-verbatim-evidence",
    riskFlags: ["source-authority-unverified", "draft-not-approved"],
    recommendation: "review-sections-and-resolve-gaps", humanReviewRequired: true,
  };
}

module.exports = { assembleContentDraft };
