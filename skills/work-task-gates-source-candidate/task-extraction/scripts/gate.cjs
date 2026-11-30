"use strict";

function indexUnique(rows, key) {
  const result = new Map(rows.map(row => [row[key], row]));
  if (result.size !== rows.length) throw new Error("Expected unique decision and commitment IDs");
  return result;
}

function gate(input) {
  if (input.syntheticOnly !== true || input.mode !== "meeting-commitments" ||
      input.upstreamSchemaVersion !== "S006@2" || !Array.isArray(input.decisions) ||
      !Array.isArray(input.commitments) || input.decisions.length > 100 || input.commitments.length > 100) {
    throw new Error("Expected synthetic S006@2 meeting commitments");
  }

  const decisions = indexUnique(input.decisions, "decisionId");
  const commitments = indexUnique(input.commitments, "candidateId");
  const replacedBy = new Map();
  for (const decision of decisions.values()) {
    if (!decision.supersedes) continue;
    if (!["reversed", "recorded-in-notes"].includes(decision.state) || replacedBy.has(decision.supersedes) || !decisions.has(decision.supersedes)) {
      throw new Error("Invalid decision supersession");
    }
    replacedBy.set(decision.supersedes, decision.decisionId);
  }
  for (const start of replacedBy.keys()) {
    const visited = new Set();
    for (let next = start; next; next = replacedBy.get(next)) {
      if (visited.has(next)) throw new Error("Cyclic decision supersession");
      visited.add(next);
    }
  }

  const candidates = [];
  const excluded = [];
  for (const item of commitments.values()) {
    const decision = decisions.get(item.relatedDecisionId);
    if (item.relatedDecisionId && !decision) throw new Error("Unknown related decision");
    const supersededBy = replacedBy.get(item.relatedDecisionId);
    if (supersededBy || decision?.state === "rejected") {
      excluded.push({
        candidateId: item.candidateId, evidenceId: item.evidenceId,
        reason: supersededBy ? "decision-superseded" : "decision-rejected", supersededBy: supersededBy ?? null,
      });
      continue;
    }

    const conditional = decision?.state === "conditional";
    const deferred = decision?.state === "deferred";
    const awaitingDecision = deferred || decision?.state === "proposed";
    if (conditional && !decision.condition) throw new Error("Conditional decision is missing its precondition");
    const decisionGate = conditional ? "awaiting-condition" : awaitingDecision ? "awaiting-decision"
      : decision ? "clear" : "not-linked";
    candidates.push({
      ...item, decisionGate, requiresConfirmation: conditional || awaitingDecision,
      precondition: conditional ? decision.condition : null,
      reviveWhen: deferred ? decision.condition ?? null : null,
    });
  }

  return { scope: "decision-gates-only", candidates, excluded };
}

function prepare({ meetingReceipt, notes }) {
  const originals = new Map(notes.commitmentCandidates.map(item => [item.candidateId, item]));
  const result = gate({
    syntheticOnly: true, mode: "meeting-commitments", upstreamSchemaVersion: "S006@2",
    decisions: notes.decisions.map(({ decisionId, decisionState, condition, supersedes }) =>
      ({ decisionId, state: decisionState, condition, supersedes })),
    commitments: notes.commitmentCandidates.map(({ candidateId, relatedDecisionId, utterance, dueAsStated, evidence }) =>
      ({ candidateId, relatedDecisionId, deliverable: utterance, dueAsStated, evidenceId: evidence[0].id })),
  });
  return {
    scope: result.scope, status: "pending-human-review", source: notes.source, meetingReceipt,
    candidates: result.candidates.map(item => ({
      ...item, requiresConfirmation: true, evidence: originals.get(item.candidateId).evidence[0],
    })),
    excluded: result.excluded.map(item => ({ ...item, evidence: originals.get(item.candidateId).evidence[0] })),
  };
}

module.exports = { prepare };
