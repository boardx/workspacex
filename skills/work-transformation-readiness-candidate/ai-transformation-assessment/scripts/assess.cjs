"use strict";

const facets = ["baseline", "accountability", "evaluation", "rollback"];

function assess(input) {
  const ids = new Set(input.workstreamIds);
  if (ids.size !== input.workstreamIds.length || input.observations.some(row => !ids.has(row.workstreamId))) {
    throw Error("Observations must reference distinct declared workstreams");
  }

  const workstreams = input.workstreamIds.map(id => {
    const checks = facets.map(facet => {
      const rows = input.observations.filter(row => row.workstreamId === id && row.facet === facet);
      const outcomes = new Set(rows.map(row => row.outcome));
      const evidenceRefs = [...new Set(rows.map(row => row.evidenceRef))];
      let state = "missing";
      if (outcomes.size === 1) state = rows[0].outcome;
      if (outcomes.size > 1) state = "conflicting";
      return { facet, state, evidenceRefs };
    });

    let readiness = "ready-for-review";
    if (checks.some(row => row.state === "missing")) readiness = "needs-evidence";
    if (checks.some(row => row.state === "gap" || row.state === "conflicting")) readiness = "has-gaps";
    return { id, readiness, checks };
  });

  return { workstreams, humanReviewRequired: true };
}

module.exports = { assess };
