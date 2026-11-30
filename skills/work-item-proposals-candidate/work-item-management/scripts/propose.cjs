"use strict";

const { createHash } = require("node:crypto");
const hash = value => createHash("sha256").update(JSON.stringify(value)).digest("hex");

function words(segmenter, value) {
  return new Set(Array.from(segmenter.segment(value.normalize("NFKC").toLowerCase()))
    .filter(word => word.isWordLike).map(word => word.segment));
}

function similarity(left, right) {
  const union = new Set([...left, ...right]).size;
  return union ? [...left].filter(word => right.has(word)).length / union : 0;
}

function unresolvedOwner(hint, members) {
  if (hint?.side === "them") return "external-party";
  if (!hint?.principalId) return "missing";
  if (hint.principalId.startsWith("agent:")) return "agent-as-owner";
  return members.has(hint.principalId) ? null : "not-in-org";
}

function propose(input) {
  const { candidates, existingItems, projectId, declaredMemberIds } = input;
  if (input.syntheticOnly !== true || existingItems.some(item => item.projectId !== projectId) ||
    new Set(candidates.map(item => item.candidateId)).size !== candidates.length ||
    new Set(existingItems.map(item => item.taskId)).size !== existingItems.length) {
    throw new Error("INPUT_INVALID");
  }

  const members = new Set(declaredMemberIds);
  const segmenter = new Intl.Segmenter(input.locale, { granularity: "word" });
  const existing = existingItems.filter(item => item.status !== "done")
    .map(item => ({ item, words: words(segmenter, item.title) }));
  const changeSetId = hash(input);
  const proposals = [];
  const needsOwner = [];
  const needsTitle = [];
  for (const { candidateId, sourceRefs, ownerHint, title: originalTitle } of candidates) {
    const base = { candidateId, sourceRefs, proposalId: hash([changeSetId, candidateId]) };
    const duplicate = existing.find(({ item }) => sourceRefs.some(ref => item.originRefs.includes(ref.id)));
    if (duplicate) {
      proposals.push({ ...base, kind: "noop-duplicate", taskId: duplicate.item.taskId, matchBasis: "origin-ref" });
      continue;
    }

    const title = originalTitle.trim().replace(/\s+/gu, " ");
    const candidateWords = words(segmenter, title);
    if (!candidateWords.size) {
      needsTitle.push(candidateId);
      continue;
    }

    const ownerIssue = unresolvedOwner(ownerHint, members);
    const owner = ownerIssue ? null : ownerHint.principalId;
    const similar = existing.map(({ item, words: itemWords }) => ({ item, score: similarity(candidateWords, itemWords) }))
      .filter(({ score }) => score >= 0.6).sort((a, b) => b.score - a.score);
    const sameOwner = similar.find(({ item }) => owner === null || owner === item.ownerUserId);
    if (sameOwner) {
      proposals.push({ ...base, kind: "merge-suggestion", taskId: sameOwner.item.taskId,
        matchBasis: "title-similarity", similarity: sameOwner.score });
    } else if (ownerIssue) {
      needsOwner.push({ candidateId, reason: ownerIssue });
    } else {
      proposals.push({ ...base, kind: "draft-create", title, ownerUserId: owner, targetStatus: "todo",
        possibleDuplicateOf: similar.map(({ item }) => item.taskId) });
    }
  }

  return {
    projectId, changeSetId, mode: "materialize-review", effectState: "proposed-not-applied",
    proposals, needsOwner, needsTitle, humanReviewRequired: true,
  };
}

module.exports = { propose };
