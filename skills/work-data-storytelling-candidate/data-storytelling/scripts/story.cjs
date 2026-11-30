"use strict";

const limits = { "60s": 2, "5min": 4, deep: 5 };

function draft(input) {
  if (input.syntheticOnly !== true || input.mode !== "ad-hoc" ||
      !["exec", "manager", "practitioner"].includes(input.audience.level)) throw Error("S172_INTERNAL_SYNTHETIC_DRAFT_REQUIRED");
  const chinese = input.locale === "zh-CN";
  const notice = chinese ? "来自用户提供数字，未经校验。" : "User-provided figures, unverified.";
  const noConclusion = chinese ? "目前资料不足以作出结论。" : "The supplied observations do not support a conclusion.";
  const seen = new Set();
  const beats = [];
  const omissions = [];
  for (const row of input.inlineResults) {
    if (seen.has(row.resultId)) throw Error("S172_DUPLICATE_RESULT");
    seen.add(row.resultId);
    const reason = row.value === null ? "unknown-value"
      : row.unit === "percent" && !row.denominator ? "missing-denominator"
      : beats.length >= limits[input.audience.timeBudget] ? "time-budget" : null;
    if (reason) {
      omissions.push({ resultId: row.resultId, reason });
      continue;
    }
    const base = `${row.value} ${row.unit === "percent" ? "%" : row.unit}`;
    const sample = row.unit === "percent" ? (chinese ? `（分母 ${row.denominator}）` : ` (denominator: ${row.denominator})`) : "";
    const body = chinese ? `初步记录：${base}${sample}。` : `Preliminary observation: ${base}${sample}.`;
    beats.push({
      anchor: { kind: "inline", id: row.resultId, source: row.source },
      body, sourceValue: row.value, unit: row.unit, ...(row.denominator ? { denominator: row.denominator } : {}),
      assertionStrength: "preliminary", causalLanguage: false,
    });
  }
  return {
    scope: "synthetic-unverified-observation-draft", mode: "ad-hoc", locale: input.locale,
    governingMessage: { text: noConclusion, messageKind: "no-conclusion", assertionStrength: "hypothesis" },
    beats, omissions,
    claimsLedger: beats.map(({ anchor }, index) => ({ beatIndex: index + 1, anchorRef: anchor.id, assertionStrength: "preliminary" })),
    rendered: [noConclusion, notice, ...beats.map(beat => "- " + beat.body)].join("\n"),
    requiresHumanReview: true,
  };
}

module.exports = { draft };
