"use strict";

function prepare(input) {
  return { ...input, status: "pending-review", missingChecks: ["S158", "S014"] };
}

module.exports = { prepare };
