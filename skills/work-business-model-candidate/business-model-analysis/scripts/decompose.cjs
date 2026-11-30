"use strict";

const elements = [
  "customer-segments", "value-propositions", "channels", "customer-relationships", "revenue-streams",
  "key-resources", "key-activities", "key-partners", "cost-structure",
];

function decompose(input) {
  const sourceRefs = new Set(input.sources.map(source => source.ref));
  if (input.compatibility !== "S199-synthetic-canvas-v1" || input.syntheticOnly !== true || input.mode !== "decompose" ||
      Object.hasOwn(input, "financials") || sourceRefs.size !== input.sources.length ||
      input.statements.some(item => !elements.includes(item.element) || (item.sourceRef && !sourceRefs.has(item.sourceRef)))) {
    return { ok: false, error: "BMODEL_INPUT_INVALID" };
  }

  const usedSources = new Set();
  const canvas = elements.map(element => {
    const entries = input.statements.filter(item => item.element === element).map(({ statement, sourceRef }) => {
      if (!sourceRef) return { evidenceState: "stated", statement };
      usedSources.add(sourceRef);
      return { evidenceState: "stated", statement, sourceRef };
    });
    return { element, entries: entries.length > 0 ? entries : [{ evidenceState: "missing", statement: null }] };
  });

  return {
    ok: true, mode: "decompose", status: "provisional", sensitivity: "exec-confidential", subject: input.subject,
    canvas, unmappedSourceRefs: input.sources.filter(item => !usedSources.has(item.ref)).map(item => item.ref),
    limitations: ["source-claims-unverified", "unit-economics-not-evaluated"],
  };
}

module.exports = { decompose };
