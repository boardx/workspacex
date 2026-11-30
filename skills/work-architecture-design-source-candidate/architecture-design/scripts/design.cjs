"use strict";

function design(input) {
  if (input.syntheticOnly !== true) throw Error("S173_SYNTHETIC_DRAFT_REQUIRED");
  const remaining = new Map();
  const risks = [];
  for (const component of input.components) {
    if (remaining.has(component.id)) throw Error("S173_DUPLICATE_COMPONENT");
    remaining.set(component.id, new Set());
    if (component.evidenceRef === null) risks.push({ code: "component-evidence-missing", componentId: component.id });
  }
  const edges = new Set();
  let unmapped = false;
  for (const { dependent, prerequisite, evidenceRef } of input.dependencies) {
    const key = JSON.stringify([dependent, prerequisite]);
    if (edges.has(key)) throw Error("S173_DUPLICATE_DEPENDENCY");
    edges.add(key);
    if (!remaining.has(dependent) || !remaining.has(prerequisite)) {
      risks.push({ code: "unmapped-dependency", dependent, prerequisite });
      unmapped = true;
    } else remaining.get(dependent).add(prerequisite);
    if (evidenceRef === null) risks.push({ code: "dependency-evidence-missing", dependent, prerequisite });
  }

  const prerequisiteLayers = [];
  if (!unmapped) {
    while (remaining.size) {
      const next = [...remaining].filter(([, prerequisites]) => prerequisites.size === 0).map(([id]) => id).sort();
      if (!next.length) {
        risks.push({ code: "dependency-cycle-or-blocked", componentIds: [...remaining.keys()].sort() });
        break;
      }
      prerequisiteLayers.push(next);
      for (const id of next) remaining.delete(id);
      for (const prerequisites of remaining.values()) for (const id of next) prerequisites.delete(id);
    }
  }

  return {
    scope: "synthetic-architecture-dependency-draft",
    validation: risks.length ? "needs-resolution" : "ready-for-review",
    components: input.components, dependencies: input.dependencies, source: input.source, prerequisiteLayers, risks, requiresHumanReview: true,
  };
}

module.exports = { design };
