"use strict";

function review(input) {
  if (new Set(input.images.map(image => image.id)).size !== input.images.length) throw Error("Duplicate image identifier");
  const findings = input.images.map(({ id, role, alt, evidenceRef, payloadBytes }) => {
    let text = "unknown";
    if (evidenceRef !== null && alt !== null) {
      const hasText = alt.trim().length > 0;
      text = "appropriate-form";
      if (role === "decorative" && hasText) text = "decorative-alt-nonempty";
      if (role === "informative" && !hasText) text = "informative-alt-missing";
    }
    let payload = "unknown";
    if (evidenceRef !== null && payloadBytes !== null) {
      payload = payloadBytes > input.maxPayloadBytes ? "above-budget" : "within-budget";
    }
    return { id, evidenceRef, text, payload };
  });
  return { findings, humanReviewRequired: true };
}

module.exports = { review };
