"use strict";

function reconcile(input) {
  const keys = new Set(input.handoffs.map(row => JSON.stringify([row.fromStage, row.toStage])));
  if (keys.size !== input.handoffs.length || input.handoffs.some(row => row.fromStage === row.toStage)) {
    throw Error("Duplicate or self-referential handoff");
  }
  const handoffs = input.handoffs.map(({ fromStage, toStage, sent, received, evidenceRef }) => {
    const row = { fromStage, toStage, evidenceRef };
    if (sent === null || received === null || evidenceRef === null) {
      return { ...row, delta: null, state: "missing-evidence" };
    }
    const delta = received - sent;
    let state = "reconciled";
    if (delta < 0) state = "receipts-below-sends";
    if (delta > 0) state = "receipts-above-sends";
    return { ...row, delta, state };
  });
  return { window: input.window, handoffs, humanReviewRequired: true };
}

module.exports = { reconcile };
