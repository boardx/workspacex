"use strict";

function indexBy(rows, key) {
  const result = new Map();
  for (const row of rows) {
    if (result.has(row[key])) throw new Error("INPUT_INVALID");
    result.set(row[key], row);
  }
  return result;
}

function trace(input) {
  const requirements = new Set(input.requirementIds);
  if (input.syntheticOnly !== true || requirements.size !== input.requirementIds.length) {
    throw new Error("INPUT_INVALID");
  }
  const priorities = indexBy(input.requirementPriorities, "requirementId");
  const allowedPriorities = new Set(["must", "should", "could", "wont"]);
  for (const [requirementId, row] of priorities) {
    if (!requirements.has(requirementId) || !allowedPriorities.has(row.priority)) throw new Error("INPUT_INVALID");
  }
  const screens = indexBy(input.screens, "screenIndex");
  const nodes = indexBy(input.screens.flatMap(screen => screen.nodes.map(node => ({
    ...node, screenIndex: screen.screenIndex,
  }))), "nodeId");
  const criteria = indexBy(input.criteria, "criterionId");
  indexBy(input.draftSlices, "draftId");

  const covered = new Set();
  const untracedElements = [];
  for (const { screenIndex, nodeId, requirementIds } of nodes.values()) {
    if (!requirementIds.length) untracedElements.push({ screenIndex, nodeId });
    for (const id of requirementIds) {
      if (!requirements.has(id)) throw new Error("OUTPUT_INVARIANT_VIOLATION");
      covered.add(id);
    }
  }
  for (const { screenIndex, requirementId, nodeIds } of criteria.values()) {
    if (!screens.has(screenIndex) || !requirements.has(requirementId)) throw new Error("OUTPUT_INVARIANT_VIOLATION");
    for (const nodeId of nodeIds) {
      const node = nodes.get(nodeId);
      if (node?.screenIndex !== screenIndex || !node.requirementIds.includes(requirementId)) {
        throw new Error("OUTPUT_INVARIANT_VIOLATION");
      }
    }
  }

  const assignedCriteria = new Set();
  const verticalNodes = new Set();
  const workItemDrafts = input.draftSlices.map(draft => {
    const requirementIds = new Set();
    const screenIndexes = new Set();
    const nodeIds = new Set();
    if (new Set(draft.criterionIds).size !== draft.criterionIds.length) throw new Error("INPUT_INVALID");
    for (const criterionId of draft.criterionIds) {
      const criterion = criteria.get(criterionId);
      if (!criterion) throw new Error("OUTPUT_INVARIANT_VIOLATION");
      assignedCriteria.add(criterionId);
      requirementIds.add(criterion.requirementId);
      screenIndexes.add(criterion.screenIndex);
      for (const nodeId of criterion.nodeIds) nodeIds.add(nodeId);
    }
    if (draft.kind === "vertical-slice") {
      for (const nodeId of nodeIds) {
        if (verticalNodes.has(nodeId)) throw new Error("OUTPUT_INVARIANT_VIOLATION");
        verticalNodes.add(nodeId);
      }
    }
    if (nodeIds.size > 100) throw new Error("OUTPUT_INVARIANT_VIOLATION");
    return { ...draft, requirementIds: [...requirementIds], screenIndexes: [...screenIndexes], nodeIds: [...nodeIds] };
  });
  if (assignedCriteria.size !== criteria.size) throw new Error("OUTPUT_INVARIANT_VIOLATION");

  const uncoveredRequirements = input.requirementIds.filter(id => !covered.has(id));
  const uncoveredMust = uncoveredRequirements.filter(id => priorities.get(id)?.priority === "must");
  const uncoveredOther = uncoveredRequirements.filter(id => priorities.get(id)?.priority !== "must");
  const scopeState = uncoveredMust.length > 0 ? "blocked"
    : uncoveredOther.length > 0 || untracedElements.length > 0 ? "with-gaps" : "clear";
  return {
    mode: "synthetic-draft-scope-check",
    prototypeVersionId: input.prototypeVersionId,
    workItemDrafts,
    uncoveredRequirements,
    uncoveredMust,
    uncoveredOther,
    scopeState,
    untracedElements,
    gapsAcceptedBy: null,
  };
}

module.exports = { trace };
