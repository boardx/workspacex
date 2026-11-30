"use strict";

const sections = ["thesis", "risk", "assumptions", "countercase"];

function check(input) {
  return {
    sections: sections.map(section => {
      const citations = input.citations.filter(row => row.section === section);
      const refs = [...new Set(citations.map(row => row.ref))];
      let state = refs.length ? "cited" : "missing";
      if (citations.some(row => row.stance === "conflicting")) state = "needs-reconciliation";
      return { section, refs, state };
    }),
    humanReviewRequired: true,
  };
}

module.exports = { check };
