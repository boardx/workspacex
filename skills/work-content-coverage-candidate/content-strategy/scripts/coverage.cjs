"use strict";

const key = ({ audience, stage, topic }) => JSON.stringify([audience, stage, topic]);

function coverage(input) {
  if (new Set(input.needs.map(key)).size !== input.needs.length ||
      new Set(input.assets.map(asset => asset.id)).size !== input.assets.length) {
    throw Error("Duplicate target or asset identity");
  }
  const findings = input.needs.map(need => {
    const matching = input.assets.filter(asset => key(asset) === key(need));
    const citedAssetIds = matching.filter(asset => asset.evidenceRef !== null).map(asset => asset.id);
    let status = "gap";
    if (matching.length) status = "unverified-asset";
    if (citedAssetIds.length === 1) status = "covered";
    if (citedAssetIds.length > 1) status = "overlap";
    if (need.evidenceRef === null) status = "missing-demand-evidence";
    return { ...need, status, citedAssetIds };
  });
  return { findings, humanReviewRequired: true };
}

module.exports = { coverage };
