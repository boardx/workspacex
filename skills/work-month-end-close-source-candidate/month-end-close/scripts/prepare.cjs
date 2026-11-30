"use strict";

const { checklist } = require("./checklist.cjs");

function prepare({ period, financeEvidence }) {
  return {
    ...checklist({ syntheticOnly: true, period, evidence: [] }),
    financeEvidence,
  };
}

module.exports = { prepare };
