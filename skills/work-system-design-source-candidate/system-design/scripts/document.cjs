"use strict";

function index(items, key, failure) {
  const result = new Map(items.map(item => [item[key], item]));
  if (result.size !== items.length) throw Error(failure);
  return result;
}

function document(input) {
  if (input.syntheticOnly !== true) throw Error("S174_SYNTHETIC_DRAFT_REQUIRED");
  const requirements = index(input.requirements, "requirementId", "S174_DUPLICATE_REQUIREMENT");
  const interfaces = index(input.interfaces, "interfaceId", "S174_DUPLICATE_INTERFACE");
  const seenMappings = new Set();
  const mappings = input.mappings.map(mapping => {
    const key = JSON.stringify([mapping.requirementId, mapping.interfaceId]);
    if (seenMappings.has(key)) throw Error("S174_DUPLICATE_MAPPING");
    seenMappings.add(key);
    const resolved = requirements.has(mapping.requirementId) && interfaces.has(mapping.interfaceId);
    return { ...mapping, status: !resolved ? "unresolved-reference" : mapping.rationaleRef === null ? "missing-rationale" : "documented" };
  });
  const requirementRows = input.requirements.map(requirement => {
    const related = mappings.filter(mapping => mapping.requirementId === requirement.requirementId);
    const blockers = [];
    if (requirement.evidenceRef === null) blockers.push("missing-requirement-evidence");
    if (!related.length) blockers.push("no-interface-mapping");
    if (related.some(mapping => !interfaces.has(mapping.interfaceId))) blockers.push("unresolved-interface");
    return { ...requirement, interfaceIds: related.map(mapping => mapping.interfaceId), blockers };
  });
  const interfaceRows = input.interfaces.map(entry => {
    const related = mappings.filter(mapping => mapping.interfaceId === entry.interfaceId && requirements.has(mapping.requirementId));
    const blockers = [];
    if (entry.contractRef === null) blockers.push("missing-interface-contract");
    if (entry.effect === "unknown") blockers.push("unknown-effect");
    if (!related.length) blockers.push("no-requirement-mapping");
    return { ...entry, requirementIds: related.map(mapping => mapping.requirementId), blockers };
  });
  const ready = [...requirementRows, ...interfaceRows].every(row => !row.blockers.length) &&
    mappings.every(mapping => mapping.status === "documented");
  return {
    scope: "synthetic-system-design-draft", source: input.source, intent: input.intent, requirements: requirementRows,
    interfaces: interfaceRows, mappings, validation: ready ? "ready-for-review" : "needs-resolution", requiresHumanReview: true,
  };
}

module.exports = { document };
