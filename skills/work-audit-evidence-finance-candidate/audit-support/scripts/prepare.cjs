"use strict";

function prepare(input) {
  return {
    ...input,
    status: "pending-review",
    receiptCoverage: "four-scoped-drafts",
    financeGate: input.financeLedgerDraft.gate,
  };
}

module.exports = { prepare };
