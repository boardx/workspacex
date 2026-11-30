"use strict";

// Narrow grammar for authored notes. Free-form lines are retained for review.
function extract({ materialKind, source, text }) {
  if (materialKind !== "notes") throw new Error("Expected annotated notes");
  const decisions = new Map();
  const commitmentCandidates = [];
  const unresolvedItems = [];
  for (const [index, quote] of text.split(/\r?\n/).entries()) {
    if (!quote.trim()) continue;
    const id = `L${index + 1}`;
    const evidence = { kind: "notes-line", id, quote };
    const revision = /^REPLACE (D[1-9]\d{0,5}) WITH (D[1-9]\d{0,5}) \| (.+)$/.exec(quote);
    if (revision) {
      const [, supersedes, decisionId, statement] = revision;
      if (!decisions.has(supersedes) || decisions.has(decisionId) ||
          [...decisions.values()].some(item => item.supersedes === supersedes)) {
        throw new Error("Ambiguous notes replacement");
      }
      decisions.set(decisionId, { decisionId, statement, decisionState: "recorded-in-notes", supersedes, evidence: [evidence] });
      continue;
    }
    const decision = /^(DECISION|PROPOSAL|CONDITIONAL) (D[1-9]\d{0,5})(?: IF ([^|]+))? \| (.+)$/.exec(quote);
    if (decision) {
      const [, label, decisionId, condition, statement] = decision;
      if (decisions.has(decisionId) || (label === "CONDITIONAL") !== Boolean(condition?.trim())) {
        throw new Error("Ambiguous decision annotation");
      }
      decisions.set(decisionId, {
        decisionId, statement,
        decisionState: label === "DECISION" ? "recorded-in-notes" : label === "PROPOSAL" ? "proposed" : "conditional",
        ...(condition ? { condition: condition.trim() } : {}), evidence: [evidence],
      });
      continue;
    }
    const commitment = /^COMMIT (D[1-9]\d{0,5}) \| (I will \S.*)$/.exec(quote);
    if (commitment) {
      const [, relatedDecisionId, utterance] = commitment;
      commitmentCandidates.push({
        candidateId: `C${index + 1}`, relatedDecisionId, utterance, side: "unknown",
        dueAsStated: null, requiresConfirmation: true, evidence: [evidence],
      });
      continue;
    }
    unresolvedItems.push({ reason: "unclassified-notes-line", evidence });
  }

  if (commitmentCandidates.some(item => !decisions.has(item.relatedDecisionId))) {
    throw new Error("Commitment has no linked decision annotation");
  }
  return {
    scope: "annotated-notes-only", materialKind, source, decisions: [...decisions.values()],
    commitmentCandidates, unresolvedItems, deliveryState: "draft-not-sent", distributionHint: "author-only",
  };
}

module.exports = { extract };
