"use strict";

function collect(input) {
  if (new Set(input.observations.map(row => row.id)).size !== input.observations.length) throw Error("Duplicate observation");
  const evidence = new Map();
  const exclusions = { consentUnavailable: 0, nonDirect: 0, missingEvidence: 0 };
  for (const row of input.observations) {
    if (row.consent !== "approved-fixture") {
      exclusions.consentUnavailable++;
    } else if (row.origin !== "direct") {
      exclusions.nonDirect++;
    } else if (row.evidenceRef === null) {
      exclusions.missingEvidence++;
    } else {
      const refs = evidence.get(row.account) ?? new Set();
      refs.add(row.evidenceRef);
      evidence.set(row.account, refs);
    }
  }
  const customers = [...evidence].map(([account, refs]) => ({ account, directRefs: [...refs] }));
  return { customers, exclusions, humanReviewRequired: true };
}

module.exports = { collect };
