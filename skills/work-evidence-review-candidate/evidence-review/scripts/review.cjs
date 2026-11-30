"use strict";

const coordinate = /^[a-zA-Z0-9_-]{1,80}$/;
const row = /^metric=([a-zA-Z0-9_-]{1,80}); scope=([a-zA-Z0-9_-]{1,80}); period=([a-zA-Z0-9_-]{1,80}); unit=([a-zA-Z0-9_-]{1,80}); value=(-?(?:0|[1-9][0-9]*))$/;

function compare(claim, quote) {
  const match = row.exec(quote);
  if (!match || match[0] !== quote) throw new Error("UNSUPPORTED_SYNTHETIC_RECORD");
  const [, metric, scope, period, unit, rawValue] = match;
  const value = Number(rawValue);
  if (!Number.isSafeInteger(value)) throw new Error("UNSUPPORTED_SYNTHETIC_RECORD");
  if (metric !== claim.metric || scope !== claim.scope || period !== claim.period || unit !== claim.unit) {
    return "irrelevant";
  }
  return value === claim.value ? "supports" : "contradicts";
}

function review(input) {
  if (input.syntheticOnly !== true) throw new Error("SYNTHETIC_RUN_REQUIRED");
  const { claims, observations } = input;
  const claimIds = new Set(claims.map(claim => claim.claimId));
  if (!claims.length || claimIds.size !== claims.length ||
      new Set(observations.map(item => item.evidenceId)).size !== observations.length ||
      observations.some(item => !claimIds.has(item.claimId)) ||
      claims.some(claim => !Number.isSafeInteger(claim.value) ||
        [claim.metric, claim.scope, claim.period, claim.unit].some(value => !coordinate.test(value)))) {
    throw new Error("INVALID_SYNTHETIC_COMPARISON");
  }
  return {
    scope: "synthetic-descriptive-comparison",
    appraisal: "pending-independent-review",
    claims: claims.map(claim => ({
      claimId: claim.claimId,
      links: observations.filter(item => item.claimId === claim.claimId).map(item => ({
        evidenceId: item.evidenceId, quote: item.quote, source: item.source,
        relation: compare(claim, item.quote),
      })),
      // A comparison assigns no source tier, independence or wider factual confidence.
      certainty: "insufficient",
      allowedAssertion: "omit",
    })),
  };
}

module.exports = { review };
