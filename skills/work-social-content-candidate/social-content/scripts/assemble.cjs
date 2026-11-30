"use strict";

function assembleSocialDrafts(input) {
  if (input.syntheticOnly !== true) throw new Error("S053_SYNTHETIC_INPUT_REQUIRED");
  const { scope, facts, variants, titleFactId } = input;
  const factsById = new Map(facts.map(fact => [fact.factId, fact]));
  if (factsById.size !== facts.length || new Set(variants.map(item => item.channel)).size !== variants.length) {
    throw new Error("S053_DUPLICATE_ID");
  }
  const title = factsById.get(titleFactId);
  if (!title?.required) throw new Error("S053_REQUIRED_TITLE_MISSING");
  for (const fact of facts) {
    if (!fact.quote.trim() || fact.sourceText.slice(fact.offset, fact.offset + fact.quote.length) !== fact.quote) {
      throw new Error("S053_QUOTE_NOT_VERBATIM");
    }
  }

  const required = [title, ...facts.filter(fact => fact.required && fact.factId !== titleFactId)];
  const optional = facts.filter(fact => !fact.required);
  const requiredFactIds = required.map(fact => fact.factId);
  const authored = variants.map(variant => {
    const separator = variant.channel === "compact-feed" ? " · " : "\n\n";
    const selected = [...required];
    const omittedOptionalFactIds = [];
    let text = selected.map(fact => fact.quote).join(separator);
    let scalarCount = Array.from(text).length;
    if (scalarCount > variant.maxScalars) {
      return {
        ...variant, state: "required-content-over-budget", text: null, scalarCount: null,
        coveredFacts: [], omittedOptionalFactIds: optional.map(fact => fact.factId), requiredFactIds,
      };
    }

    const separatorWidth = Array.from(separator).length;
    for (const fact of optional) {
      const additional = separatorWidth + Array.from(fact.quote).length;
      if (scalarCount + additional > variant.maxScalars) {
        omittedOptionalFactIds.push(fact.factId);
        continue;
      }
      text += separator + fact.quote;
      scalarCount += additional;
      selected.push(fact);
    }
    return {
      ...variant, state: "draft-for-review", text, scalarCount,
      coveredFacts: selected.map(({ factId, source }) => ({ factId, source })),
      omittedOptionalFactIds, requiredFactIds,
    };
  });

  return {
    summary: "Review the synthetic channel draft variants and any required evidence that could not fit.",
    scope, variants: authored,
    assumptions: ["fixture-channel-budgets-in-unicode-scalars"],
    validation: "compared-verbatim-fixture-anchors-and-budget",
    riskFlags: ["source-authority-unverified", "publication-not-authorized"],
    recommendation: "review-drafts-and-required-evidence", humanReviewRequired: true,
  };
}

module.exports = { assembleSocialDrafts };
