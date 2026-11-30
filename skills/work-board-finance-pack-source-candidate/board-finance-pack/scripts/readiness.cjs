"use strict";

const sections = {
  operating: { skill: "S079", field: "resultMinorUnits", needsFollowUp: value => value < 0n },
  variance: { skill: "S085", field: "deltaMinorUnits", needsFollowUp: value => value !== 0n },
  liquidity: { skill: "S081", field: "minimumBalanceMinorUnits", needsFollowUp: value => value < 0n },
};

function readiness(input) {
  if (input.syntheticOnly !== true) throw new Error("S091_SYNTHETIC_INPUT_REQUIRED");
  const seen = new Set();
  const rows = Object.entries(sections).map(([name, rule]) => {
    const section = input.sections[name];
    if (section === null) return [name, { status: "missing-source", observedMinorUnits: null, receipt: null }];
    const { receipt } = section;
    if (receipt.stableId !== rule.skill || receipt.month !== input.month || receipt.currency !== input.currency) {
      throw new Error("S091_SOURCE_CONTEXT_MISMATCH");
    }
    if (seen.has(receipt.trialRunId)) throw new Error("S091_DUPLICATE_SOURCE_TRIAL");
    seen.add(receipt.trialRunId);
    const observedMinorUnits = section[rule.field];
    const status = observedMinorUnits === null ? "unknown-result" :
      rule.needsFollowUp(BigInt(observedMinorUnits)) ? "needs-follow-up" : "available-for-review";
    return [name, { status, observedMinorUnits, receipt }];
  });
  return {
    scope: "synthetic-board-finance-readiness", month: input.month, currency: input.currency, projectId: input.projectId,
    sections: Object.fromEntries(rows),
    requiresHumanReview: true,
    validation: rows.every(([, detail]) => detail.status === "available-for-review") ? "available-for-review" : "needs-follow-up",
  };
}

module.exports = { readiness };
