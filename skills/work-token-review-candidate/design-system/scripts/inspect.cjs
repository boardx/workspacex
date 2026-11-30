"use strict";

const literals = {
  color: /^#[\da-f]{6}$/i,
  space: /^(?:0|(?:0|[1-9]\d*)(?:\.\d+)?(?:px|rem))$/,
  "type-scale": /^(?:0|[1-9]\d*)(?:\.\d+)?(?:px|rem)$/,
};

function resolve(original, index) {
  const visited = new Set();
  const path = [original.id];
  const evidence = new Set();
  let current = original;
  let missingEvidence = false;
  const result = (state, resolved = null) => ({
    id: original.id, family: original.family, path, evidenceRefs: [...evidence], resolved, state,
  });
  for (;;) {
    if (!current) return result("missing-target");
    if (visited.has(current.id)) return result("cyclic");
    if (current.family !== original.family) return result("type-mismatch");
    visited.add(current.id);
    if (current.evidenceRef === null) missingEvidence = true;
    else evidence.add(current.evidenceRef);
    if (current.value.kind === "literal") {
      if (!literals[current.family].test(current.value.text)) return result("invalid-literal");
      return missingEvidence ? result("missing-evidence") : result("resolved", current.value.text);
    }
    path.push(current.value.target);
    current = index.get(current.value.target);
  }
}

function inspect(input) {
  const index = new Map(input.tokens.map(token => [token.id, token]));
  if (index.size !== input.tokens.length) throw Error("Duplicate token identifier");
  return { tokens: input.tokens.map(token => resolve(token, index)), humanReviewRequired: true };
}

module.exports = { inspect };
