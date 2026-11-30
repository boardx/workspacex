"use strict";

const order = ["evidence-review", "discussion", "correction-window", "record-review"];

function review(input) {
  const positions = new Map(input.phases.map((row, position) => [row.phase, position]));
  if (positions.size !== input.phases.length) throw Error("Duplicate review phase");

  const checks = order.map((phase, expected) => {
    const position = positions.get(phase);
    if (position === undefined) return { phase, position: null, guideRef: null, state: "missing" };
    const conflicts = order.some((other, index) => {
      const otherPosition = positions.get(other);
      return otherPosition !== undefined && (index < expected && otherPosition > position || index > expected && otherPosition < position);
    });
    const { guideRef } = input.phases[position];
    let state = guideRef === null ? "uncited" : "present";
    if (conflicts) state = "out-of-order";
    return { phase, position, guideRef, state };
  });
  return { checks, humanReviewRequired: true };
}

module.exports = { review };
