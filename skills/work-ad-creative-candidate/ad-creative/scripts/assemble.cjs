"use strict";

const slots = ["headline", "description", "disclosure"];

function assembleCreativeComparison(input) {
  if (input.syntheticOnly !== true) throw new Error("S057_SYNTHETIC_INPUT_REQUIRED");
  const { scope, placement, axis, budgets, fragments, control, alternatives } = input;
  const byId = new Map(fragments.map(item => [item.fragmentId, item]));
  if (byId.size !== fragments.length || new Set(alternatives.map(item => item.variantId)).size !== alternatives.length) {
    throw new Error("S057_DUPLICATE_ID");
  }
  for (const fragment of fragments) {
    if (!fragment.text.trim() || fragment.contextText.slice(fragment.offset, fragment.offset + fragment.text.length) !== fragment.text) {
      throw new Error("S057_NONVERBATIM_FRAGMENT");
    }
  }

  function build(selection) {
    const draft = {};
    for (const slot of slots) {
      const fragment = byId.get(selection[slot]);
      if (!fragment || fragment.slot !== slot) throw new Error("S057_FRAGMENT_SLOT_MISMATCH");
      const { fragmentId, text, source } = fragment;
      draft[slot] = { fragmentId, text, source };
    }
    return draft;
  }
  function overBudget(draft) {
    return slots.some(slot => Array.from(draft[slot].text).length > budgets[slot]);
  }

  const baseline = build(control);
  if (overBudget(baseline)) throw new Error("S057_CONTROL_OVER_BUDGET");
  const authored = alternatives.map(({ variantId, selection }) => {
    const draft = build(selection);
    const flags = [];
    if (draft[axis].text === baseline[axis].text) flags.push("no-effective-axis-change");
    if (slots.some(slot => slot !== axis && selection[slot] !== control[slot])) flags.push("uncontrolled-slot-change");
    if (overBudget(draft)) flags.push("slot-over-budget");
    return {
      variantId, status: flags.length ? "hold-for-review" : "draft-for-review",
      draft: flags.length ? null : draft, flags,
    };
  });

  return {
    summary: "Review each synthetic creative comparison and its exact source fragments.",
    scope, placement, axis, control: baseline, alternatives: authored,
    assumptions: ["single-variable-synthetic-placement"],
    validation: "checked-verbatim-fragments-fixed-slots-and-budgets",
    riskFlags: ["source-authority-unverified", "no-market-performance-measured"],
    recommendation: "review-creative-evidence-and-controls", humanReviewRequired: true,
  };
}

module.exports = { assembleCreativeComparison };
