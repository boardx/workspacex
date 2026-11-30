"use strict";

const slots = ["subject", "change", "baseline", "metric", "timeWindow"];
const text = value => typeof value === "string" && value.trim().length > 0;

function framePlan(input) {
  if (input?.compatibility !== "S170-synthetic-organizational-frame-v1" || input.syntheticOnly !== true ||
      input.mode !== "plan" || input.planningRegime !== "organizational" || !Array.isArray(input.items) ||
      input.items.length < 1 || input.items.length > 15 ||
      new Set(input.items.map(item => item.questionId)).size !== input.items.length ||
      input.items.some(item => !/^Q(?:[1-9]|1[0-5])$/.test(item.questionId) || !item.frame ||
        slots.some(slot => item.frame[slot] !== null && !text(item.frame[slot])))) {
    return { ok: false, error: "PLAN_INPUT_INVALID" };
  }
  if (!text(input.decisionContext?.decision)) return { ok: false, error: "PLAN_DECISION_CONTEXT_MISSING" };

  const items = input.items.map(item => {
    const frame = Object.fromEntries(slots.map(slot => [slot, item.frame[slot]]));
    const openSlots = slots.filter(slot => frame[slot] === null);
    const scoped = { questionId: item.questionId, frame };
    if (openSlots.length) return { ...scoped, status: "needs-context", openSlots };
    return {
      ...scoped, status: "draft-ready", claimType: "descriptive", minimumEvidenceDesign: "system-record",
      answerCriteria: "matching-baseline-and-current-aggregate-records-with-identical-metric-definitions",
    };
  });

  return {
    ok: true, status: "draft-review-required", framework: "org-frame",
    decisionContext: { decision: input.decisionContext.decision }, items,
    limitations: ["descriptive-only", "evidence-not-collected"],
  };
}

module.exports = { framePlan };
