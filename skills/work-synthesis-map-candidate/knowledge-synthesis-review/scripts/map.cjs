"use strict";

const { createHash } = require("node:crypto");

const hashKey = parts => createHash("sha256").update(JSON.stringify(parts)).digest("hex");
function normalizedTime(value) {
  const millis = Date.parse(value);
  if (!Number.isFinite(millis) || new Date(millis).toISOString() !== value) throw new Error("S169_INVALID_EFFECTIVE_TIME");
  return millis;
}

function buildSynthesisMap(input) {
  if (input.syntheticOnly !== true) throw new Error("S169_SYNTHETIC_INPUT_REQUIRED");
  const { scope, items } = input;
  const questionIds = new Set(scope.questionIds);
  if (questionIds.size !== scope.questionIds.length) throw new Error("S169_DUPLICATE_QUESTION");

  const groups = new Map();
  const seen = new Set();
  const outOfScope = [];
  let inScopeCount = 0;
  for (const item of items) {
    const { itemId, topicId, projectId, questionId, slotId, contextId, statement, quote, offset, sourceText, revision } = item;
    if (projectId !== scope.projectId) throw new Error("S169_SOURCE_SCOPE_MISMATCH");
    if (seen.has(itemId)) throw new Error("S169_DUPLICATE_ITEM");
    seen.add(itemId);
    if (topicId !== scope.topicId || !questionIds.has(questionId)) {
      outOfScope.push({ itemId, reason: "outside-topic-or-question" });
      continue;
    }
    if (sourceText.slice(offset, offset + quote.length) !== quote) throw new Error("S169_QUOTE_NOT_VERBATIM");
    if (revision?.effectiveAt != null) normalizedTime(revision.effectiveAt);
    inScopeCount++;

    const tuple = [questionId, slotId, contextId];
    const key = JSON.stringify(tuple);
    const unitId = `ks_${hashKey([scope.projectId, scope.topicId, ...tuple, statement, revision?.decisionId, revision?.effectiveAt])}`;
    let group = groups.get(key);
    if (!group) {
      group = new Map();
      groups.set(key, group);
    }
    let unit = group.get(unitId);
    if (!unit) {
      unit = { unitId, questionId, slotId, contextId, statement, revision, knowledgeState: "待复核", provenance: [] };
      group.set(unitId, unit);
    }
    unit.provenance.push({ ...item.provenance, itemId, quote });
  }

  const units = [];
  const relations = [];
  const gaps = [];
  const coveredQuestions = new Set();
  for (const [key, group] of groups) {
    const [questionId, slotId, contextId] = JSON.parse(key);
    coveredQuestions.add(questionId);
    const entries = [...group.values()].sort((a, b) => a.unitId < b.unitId ? -1 : 1);
    const firstDecision = entries[0].revision?.decisionId;
    const revisionStream = entries.length > 1 && firstDecision !== undefined &&
      entries.every(entry => entry.revision?.decisionId === firstDecision);
    const timestamps = entries.map(entry => entry.revision?.effectiveAt ?? null);
    if (revisionStream && timestamps.every(value => value !== null) && new Set(timestamps).size === entries.length) {
      const ordered = [...entries].sort((a, b) => a.revision.effectiveAt < b.revision.effectiveAt ? -1 : 1);
      for (let index = 1; index < ordered.length; index++) {
        const earlier = ordered[index - 1];
        earlier.knowledgeState = "被替代";
        relations.push({ from: ordered[index].unitId, to: earlier.unitId,
          type: "supersedes", rationale: "later-decision-version" });
      }
    } else {
      if (revisionStream) gaps.push({ kind: "ordering-unknown", questionId, slotId, contextId });
      for (let i = 0; i < entries.length; i++) {
        for (let j = i + 1; j < entries.length; j++) {
          if (entries[i].statement !== entries[j].statement) relations.push({
            from: entries[i].unitId, to: entries[j].unitId, type: "contradicts", rationale: "different-statements-in-same-context",
          });
        }
      }
    }

    for (const entry of entries) {
      if (new Set(entry.provenance.map(ref => ref.rootKey)).size === 1) {
        gaps.push({ kind: "single-cluster", unitId: entry.unitId });
      }
      entry.provenance.sort((a, b) => a.itemId < b.itemId ? -1 : 1);
      units.push(entry);
    }
  }
  for (const questionId of scope.questionIds) {
    if (!coveredQuestions.has(questionId)) gaps.push({ kind: "uncovered-rq", questionId });
  }

  return {
    mode: "synthetic-proposition-map", scope, units, relations, gaps, outOfScope,
    mergedDuplicates: inScopeCount - units.length, sourceAuthorityVerified: false, humanReviewRequired: true,
  };
}

module.exports = { buildSynthesisMap };
