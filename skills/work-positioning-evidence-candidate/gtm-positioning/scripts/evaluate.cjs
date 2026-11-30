"use strict";

function evaluate(input) {
  const proposals = new Map(input.proposals.map(proposal => [proposal.id, proposal]));
  if (proposals.size !== input.proposals.length) throw Error("Duplicate positioning proposal");
  if (input.citations.some(citation => !proposals.has(citation.proposalId))) throw Error("Undeclared positioning proposal");

  const unaligned = new Set();
  const findings = input.proposals.map(proposal => {
    const supporting = new Set();
    const contradicting = new Set();
    for (const citation of input.citations) {
      if (citation.proposalId !== proposal.id) continue;
      if (citation.audience !== proposal.audience || citation.benefit !== proposal.benefit || citation.alternative !== proposal.alternative) {
        unaligned.add(citation.ref);
        continue;
      }
      const refs = citation.relation === "supports" ? supporting : contradicting;
      refs.add(citation.ref);
    }
    let state = supporting.size ? "ready-for-review" : "needs-evidence";
    if (contradicting.size) state = supporting.size ? "mixed-evidence" : "contradicted";
    return { ...proposal, state, supportingRefs: [...supporting], contradictingRefs: [...contradicting] };
  });
  return { findings, unalignedRefs: [...unaligned], humanReviewRequired: true };
}

module.exports = { evaluate };
