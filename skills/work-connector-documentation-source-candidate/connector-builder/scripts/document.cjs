"use strict";

function uniqueByName(fields, code) {
  const byName = new Map(fields.map(field => [field.name, field]));
  if (byName.size !== fields.length) throw Error(code);
  return byName;
}

function document(input) {
  if (input.syntheticOnly !== true || input.scope !== "contract-documentation") throw Error("S184_STATIC_DRAFT_REQUIRED");
  const sources = uniqueByName(input.sources, "S184_DUPLICATE_SOURCE_FIELD");
  const destinations = uniqueByName(input.destinations, "S184_DUPLICATE_DESTINATION_FIELD");
  const defined = new Map();
  for (const mapping of input.mappings) {
    if (!destinations.has(mapping.to)) throw Error("S184_UNKNOWN_DESTINATION");
    if (defined.has(mapping.to)) throw Error("S184_DUPLICATE_DESTINATION_MAPPING");
    defined.set(mapping.to, mapping.from);
  }
  const rows = input.destinations.map(field => {
    const name = defined.get(field.name);
    const source = name === undefined ? null : sources.get(name) ?? null;
    let status = "documented";
    if (name === undefined) status = field.required ? "missing-required-mapping" : "optional-unmapped";
    else if (!source) status = "unknown-source";
    else if (field.type === "unknown" || source.type === "unknown") status = "unknown-type";
    else if (field.type !== source.type) status = "type-mismatch";
    else if (field.evidenceRef === null || source.evidenceRef === null) status = "missing-evidence";
    return { ...field, sourceFieldName: name ?? null, source, status };
  });
  return {
    scope: "synthetic-connector-contract-draft", source: input.source, destinations: rows,
    status: rows.some(row => row.status !== "documented" && row.status !== "optional-unmapped") ? "needs-resolution" : "ready-for-review",
    humanReviewRequired: true,
  };
}

module.exports = { document };
