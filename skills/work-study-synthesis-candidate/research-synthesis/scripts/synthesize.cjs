"use strict";

function synthesize(input) {
  const questions = new Set(input.questions);
  if (questions.size !== input.questions.length || input.observations.some(row => !questions.has(row.question))) {
    throw Error("Duplicate or undeclared research question");
  }
  const families = new Map();
  for (const row of input.observations) {
    if (families.has(row.sourceRef) && families.get(row.sourceRef) !== row.sourceFamily) {
      throw Error("Source family changes between observations");
    }
    families.set(row.sourceRef, row.sourceFamily);
  }
  const findings = input.questions.map(question => {
    const rows = input.observations.filter(row => row.question === question);
    const familiesFor = result => [...new Set(rows.filter(row => row.result === result).map(row => row.sourceFamily))];
    const supportingFamilies = familiesFor("supports");
    const contraryFamilies = familiesFor("contradicts");
    let status = rows.length ? "inconclusive" : "missing";
    if (supportingFamilies.length) status = supportingFamilies.length > 1 ? "converges" : "one-family";
    if (contraryFamilies.length) status = supportingFamilies.length ? "contested" : "contrary-only";
    return { question, status, supportingFamilies, contraryFamilies, references: [...new Set(rows.map(row => row.sourceRef))] };
  });
  return { findings, humanReviewRequired: true };
}

module.exports = { synthesize };
