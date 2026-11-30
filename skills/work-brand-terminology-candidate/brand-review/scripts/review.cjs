"use strict";

const { createHash } = require("node:crypto");

function review(input) {
  if (input.syntheticOnly !== true || input.locale !== "en-US") {
    throw new Error("S045_UNSUPPORTED_PROFILE");
  }
  const { channel, artifactVersionId, contentSha256, text, styleguide } = input;
  if (channel !== styleguide.channel) throw new Error("S045_CHANNEL_MISMATCH");
  const digest = createHash("sha256").update(text, "utf8").digest("hex");
  if (digest !== contentSha256) throw new Error("S045_CONTENT_DIGEST_MISMATCH");
  const ids = new Set();
  const terms = new Set();
  const words = new Map();
  for (const word of text.matchAll(/[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*/g)) {
    const key = word[0].toLowerCase();
    if (!words.has(key)) words.set(key, { start: word.index, end: word.index + word[0].length, quote: word[0] });
  }
  const findings = styleguide.rules.map(({ ruleId, token, kind }) => {
    const key = token.toLowerCase();
    if (ids.has(ruleId) || terms.has(key)) throw new Error("S045_DUPLICATE_OR_CONFLICTING_RULE");
    ids.add(ruleId);
    terms.add(key);
    const anchor = words.get(key) ?? null;
    const status = kind === "required"
      ? (anchor ? "required-present" : "required-missing")
      : (anchor ? "forbidden-present" : "avoided");
    return { ruleId, token, status, anchor };
  });
  const needsRevision = findings.some(item => item.status === "required-missing" || item.status === "forbidden-present");
  return {
    scope: "brand-terminology-only",
    result: needsRevision ? "revision-requested" : "terminology-aligned",
    disposition: "human-review-required",
    channel, artifactVersionId, contentSha256,
    styleguideVersion: styleguide.styleguideVersion,
    findings,
  };
}

module.exports = { review };
