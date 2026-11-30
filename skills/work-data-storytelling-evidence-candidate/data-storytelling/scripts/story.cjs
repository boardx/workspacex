"use strict";

function draft(input) {
  if (input.scope !== "synthetic-linked-evidence-gap") throw Error("S172_LINKED_EVIDENCE_GAP_REQUIRED");
  const chinese = input.locale === "zh-CN";
  const text = chinese ? "当前证据不足以支持结论。" : "The current evidence is insufficient to support a conclusion.";
  const rendered = [text, chinese ? "以下待答项仍需人工审阅。" : "The unresolved questions still require human review."].join("\n");
  return {
    scope: input.scope, projectId: input.projectId, upstream: input.upstream, unansweredQuestionIds: input.unansweredQuestionIds,
    locale: input.locale, mode: "evidence-readout",
    governingMessage: { text, messageKind: "no-conclusion", assertionStrength: "hypothesis" },
    beats: [], rendered, requiresHumanReview: true,
  };
}

module.exports = { draft };
