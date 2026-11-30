"use strict";

function prepare(input) {
  return { ...input, status: "pending-review", missingChecks: ["S158"] };
}

module.exports = { prepare };
