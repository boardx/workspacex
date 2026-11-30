"use strict";

function check(input) {
  const sources = new Map(input.sources.map(source => [source.id, source]));
  if (sources.size !== input.sources.length || new Set(input.answers.map(answer => answer.id)).size !== input.answers.length) {
    throw Error("Duplicate answer or source identity");
  }
  const answers = input.answers.map(({ id, citation }) => {
    const source = citation && { id: citation.sourceId, revision: citation.revision };
    const result = (state, offset = null) => ({ id, state, source, offset });
    if (citation === null) return result("missing-citation");
    const exact = sources.get(citation.sourceId);
    if (!exact) return result("unknown-source");
    if (exact.revision !== citation.revision) return result("revision-mismatch");
    if (!citation.quote.trim()) return result("quote-mismatch");
    const offset = exact.excerpt.indexOf(citation.quote);
    return offset < 0 ? result("quote-mismatch") : result("quote-verified", offset);
  });
  return { answers, humanReviewRequired: true };
}

module.exports = { check };
