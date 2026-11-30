"use strict";

function exactSource(expected, actual) {
  return expected.sourceId === actual.sourceId && expected.versionId === actual.versionId && expected.sha256 === actual.sha256;
}

function reviewDiligencePacket(input) {
  if (input.syntheticOnly !== true) throw new Error("S121_SYNTHETIC_INPUT_REQUIRED");
  const { projectId, packetId, registerSource, items, observations } = input;
  const itemById = new Map(items.map(item => [item.itemId, item]));
  if (itemById.size !== items.length || items.some(item => new Set(item.requiredAnchors).size !== item.requiredAnchors.length) ||
      new Set(observations.map(observation => observation.observationId)).size !== observations.length) {
    throw new Error("S121_INVALID_REGISTER");
  }
  if (observations.some(observation => observation.projectId !== projectId || observation.packetId !== packetId ||
      !itemById.has(observation.itemId))) throw new Error("S121_SCOPE_OR_ITEM_MISMATCH");

  const rowsByArea = new Map();
  for (const item of items) {
    const rows = observations.filter(observation => observation.itemId === item.itemId);
    const exactRows = rows.filter(row => exactSource(item.expectedSource, row.source));
    const anchors = item.requiredAnchors.map(anchor => {
      const matching = exactRows.filter(row => row.anchor === anchor);
      const states = new Set(matching.map(row => row.status));
      let status = matching[0]?.status ?? "missing";
      if (states.size > 1) status = "conflicting";
      return { anchor, status, observations: matching };
    });
    const status = anchors.every(anchor => anchor.status === "reviewable") ? "anchors-reviewable" : "coverage-incomplete";
    const row = {
      ...item, status, anchors,
      obsoleteObservationIds: rows.filter(row => !exactSource(item.expectedSource, row.source)).map(row => row.observationId),
      unregisteredObservationIds: exactRows.filter(row => !item.requiredAnchors.includes(row.anchor)).map(row => row.observationId),
    };
    if (!rowsByArea.has(item.area)) rowsByArea.set(item.area, []);
    rowsByArea.get(item.area).push(row);
  }
  const areas = [...rowsByArea].map(([area, rows]) => ({
    area, items: rows, registeredItems: rows.length, reviewableItems: rows.filter(row => row.status === "anchors-reviewable").length,
  }));

  return {
    summary: "Review documentary coverage by registered area and address unreadable or missing evidence.",
    projectId, packetId, registerSource, areas,
    assumptions: ["fixture-observations-are-unverified"],
    riskFlags: ["document-coverage-only", "substantive-review-outstanding"],
    recommendation: "obtain-missing-anchors-and-review-underlying-material",
    validation: "checked-packet-source-and-anchor-coverage",
    humanReviewRequired: true,
  };
}
module.exports = { reviewDiligencePacket };
