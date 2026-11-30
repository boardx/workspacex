"use strict";

function draftProductCopy(input) {
  if (input.syntheticOnly !== true) throw new Error("S044_SYNTHETIC_INPUT_REQUIRED");
  const { scope, surface, targetAction, disclosurePolicy, selection, fragments, limits } = input;
  const byId = new Map(fragments.map(item => [item.fragmentId, item]));
  if (byId.size !== fragments.length) throw new Error("S044_DUPLICATE_FRAGMENT");

  const gaps = [];
  if (disclosurePolicy === "unknown") gaps.push({ kind: "disclosure-policy-unknown" });

  function select(role) {
    const id = selection[role];
    if (id === null && role === "disclosure" && disclosurePolicy !== "required-in-fixture") return null;
    const fragment = byId.get(id);
    if (!fragment) {
      gaps.push({ kind: "fragment-missing", role });
      return null;
    }
    if (fragment.role !== role) throw new Error("S044_FRAGMENT_ROLE_MISMATCH");
    if (!fragment.text.trim() ||
        fragment.sourceText.slice(fragment.offset, fragment.offset + fragment.text.length) !== fragment.text) {
      throw new Error("S044_FRAGMENT_NOT_VERBATIM");
    }
    if (fragment.reviewState === "unresolved") {
      gaps.push({ kind: "fragment-unresolved", role });
      return null;
    }
    const scalarCount = Array.from(fragment.text).length;
    if (scalarCount > limits[role]) {
      gaps.push({ kind: "fragment-over-budget", role });
      return null;
    }
    return { fragmentId: id, text: fragment.text, source: fragment.source, scalarCount };
  }

  const headline = select("headline");
  const description = select("description");
  const disclosure = select("disclosure");
  const nextStepText = targetAction === "review-guide" ? "Review the guide" : "Review the checklist";

  return {
    summary: gaps.length ? "Resolve the missing copy or disclosure evidence before review." : "The synthetic copy is ready for human review.",
    scope, surface, state: gaps.length ? "held-for-review" : "draft-for-review",
    draft: gaps.length ? null : { headline, description, disclosure, nextStepText },
    gaps, assumptions: ["synthetic-fragments-and-character-limits"],
    validation: "checked-selected-verbatim-fragments-and-required-disclosure",
    riskFlags: ["source-authority-unverified", "copy-not-approved"],
    recommendation: "review-copy-and-disclosure-evidence", humanReviewRequired: true,
  };
}

module.exports = { draftProductCopy };
