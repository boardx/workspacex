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
    if (decision.state !== "reversed" || replacedBy.has(decision.supersedes) || !decisions.has(decision.supersedes)) {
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

module.exports = { gate };
