"use strict";

function prepare({ projectId, budgetReceipt, budgetSource, riskSource, optionIds, observations }) {
  const options = new Map(optionIds.map(optionId => [optionId, []]));
  for (const observation of observations) {
    const entries = options.get(observation.optionId);
    if (!entries) throw new Error("Risk observation does not belong to a surviving option");
    entries.push(observation);
  }

  return {
    projectId, budgetReceipt, budgetSource, riskSource,
    status: "pending-evidence-review",
    blocker: "s171-reviewed-report-required",
    options: [...options].map(([optionId, entries]) => ({
      optionId, riskStatus: "unknown",
      evidenceStatus: entries.length ? "unreviewed" : "missing",
      observations: entries,
    })),
  };
}

module.exports = { prepare };
