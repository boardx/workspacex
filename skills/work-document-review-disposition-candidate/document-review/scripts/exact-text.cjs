"use strict";

const { createHash } = require("node:crypto");

function review(input) {
  const { reviewStandard, blocks, expectedBlockIds } = input;
  if (input.syntheticOnly !== true || !input.artifactVersionId) throw new Error("S014_TARGET_VERSION_REQUIRED");
  if (!reviewStandard || !Array.isArray(reviewStandard.criteria) || !reviewStandard.criteria.length) {
    throw new Error("S014_STANDARD_MISSING");
  }
  const expected = new Set(expectedBlockIds);
  const parsed = new Map(blocks.map(item => [item.blockId, item.text]));
  if (expected.size !== expectedBlockIds.length || parsed.size !== blocks.length ||
      blocks.some(item => !expected.has(item.blockId) || !item.text.trim()) ||
      new Set(reviewStandard.criteria.map(item => item.criterionId)).size !== reviewStandard.criteria.length) {
    throw new Error("S014_INVALID_BLOCK_OR_CRITERION");
  }
  const contentHash = createHash("sha256").update(JSON.stringify([expectedBlockIds, blocks])).digest("hex");
  if (input.contentHash !== contentHash) throw new Error("S014_TARGET_DIGEST_MISMATCH");
  const parseCoverage = parsed.size / expected.size;
  if (parseCoverage < 0.95 || reviewStandard.criteria.some(item => !parsed.has(item.blockId))) {
    throw new Error("S014_PARSE_INSUFFICIENT");
  }

  return {
    scope: "exact-text-criteria-only", artifactVersionId: input.artifactVersionId, contentHash,
    status: "pending-review", sources: input.sources,
    reviewStandard: { standardId: reviewStandard.standardId, standardVersion: reviewStandard.standardVersion },
    parseCoverage, notReviewed: expectedBlockIds.filter(id => !parsed.has(id)),
    criteria: reviewStandard.criteria.map(({ criterionId, blockId, requiredText }) => {
      if (!requiredText.trim()) throw new Error("S014_INVALID_BLOCK_OR_CRITERION");
      return parsed.get(blockId).includes(requiredText)
        ? { criterionId, status: "met", anchor: { blockId, quote: requiredText } }
        : { criterionId, status: "not-met", anchor: { blockId, quote: "", absenceNote: "Required exact text absent from the specified block." } };
    }),
  };
}

module.exports = { review };
