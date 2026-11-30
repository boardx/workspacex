"use strict";

function luminance(color) {
  const channels = [1, 3, 5].map(offset => parseInt(color.slice(offset, offset + 2), 16) / 255);
  const [red, green, blue] = channels.map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  return red * 0.2126 + green * 0.7152 + blue * 0.0722;
}

function contrast(input) {
  const ids = new Set(input.observations.map(row => row.id));
  if (ids.size !== input.observations.length) throw Error("Duplicate observation identifier");
  const checks = input.observations.map(({ id, foreground, background, requiredRatio, evidenceRef }) => {
    if (foreground === null || background === null || evidenceRef === null) {
      return { id, requiredRatio, measuredRatio: null, evidenceRef, state: "missing-evidence" };
    }
    const front = luminance(foreground);
    const back = luminance(background);
    const measuredRatio = (Math.max(front, back) + 0.05) / (Math.min(front, back) + 0.05);
    return { id, requiredRatio, measuredRatio, evidenceRef, state: measuredRatio >= requiredRatio ? "meets-threshold" : "below-threshold" };
  });
  return { checks, humanReviewRequired: true };
}

module.exports = { contrast };
