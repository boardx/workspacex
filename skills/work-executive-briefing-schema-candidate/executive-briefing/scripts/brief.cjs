"use strict";

const rank = { omit: 0, "hypothesis-only": 1, preliminary: 2, likely: 3, state: 4 };
const elevated = /证明|确定|导致|一定|结论|\b(?:proves?|certain(?:ly)?|caused?|will|conclusion|bluf|bottom line)\b/iu;
const lexicons = {
  "zh-CN": {
    prefix: "初步材料提到：", notice: "初步草稿：内容未经服务端证据核验，正式简报请发起 W001",
    notDecided: "尚未形成决定。", unit: "cjk-chars",
    count: text => (text.match(/\p{Script=Han}/gu) ?? []).length,
  },
  "en-US": {
    prefix: "Preliminary material mentions: ",
    notice: "Preliminary draft: the contents have not been verified by the server. Start W001 for a formal brief.",
    notDecided: "No decision has been made.", unit: "words",
    count: text => text.trim().split(/\s+/u).filter(Boolean).length,
  },
};

function refused(code, detail, retryable = false) {
  return { ok: false, error: { code: `S020_${code}`, retryable, detail } };
}

function ceiling(item) {
  return Math.min(rank[item.allowedAssertion], rank[item.overclaimAllowed ?? item.allowedAssertion]);
}

function brief(input) {
  const { audience, items, lengthBudget, mode, requiredCaveats } = input;
  const locale = lexicons[audience.locale];
  if (!locale || !["self", "team"].includes(audience.tier) || !["workflow-stage", "direct-chat"].includes(mode) ||
      lengthBudget.bodyUnit !== locale.unit || new Set(items.map(item => item.claimId)).size !== items.length) {
    return refused("INPUT_INVALID", "Unsupported scope, invalid locale budget unit or duplicate claim ID.");
  }
  if (mode === "workflow-stage") {
    const possibleLead = items.some(item => ceiling(item) >= rank.likely && (!input.requireIndependentSupport ||
      (item.independentSupportCount >= 2 && new Set(item.supportClusterIds).size >= 2)));
    if (!possibleLead) return refused("BLUF_UNSUPPORTED", "No supplied claim meets the lead threshold.");
    return refused("DEPENDENCY_UNAVAILABLE", "No trusted report reader is configured for this candidate.", true);
  }

  const keyPoints = [];
  for (const item of items) {
    if (ceiling(item) < rank.preliminary) continue;
    const supplied = (item.partialSupportedVersion ?? item.text).trim();
    const text = locale.prefix + supplied;
    // Never rephrase an overclaim by guessing at its underlying facts.
    if (!supplied || elevated.test(supplied) || text.length > 240) continue;
    keyPoints.push({
      text, refId: item.claimId, refKind: "audited-claim", assertion: "preliminary",
      comparisonShown: false, usedPartialVersion: item.partialSupportedVersion !== undefined,
    });
    if (keyPoints.length === 5) break;
  }
  if (!keyPoints.length) return refused("INSUFFICIENT_POINTS", "No claim can be rendered as a preliminary point.");
  const first = keyPoints[0];
  const lead = { text: first.text, refId: first.refId, assertion: "preliminary" };
  const caveats = [...requiredCaveats];
  // The lead mirrors the first qualifying point, as direct-chat allows a one-point draft.
  const fixedLength = locale.count([input.question, lead.text, locale.notice, ...caveats, locale.notDecided].join(" "));
  while (keyPoints.length > 1 && fixedLength + locale.count(keyPoints.map(point => point.text).join(" ")) > lengthBudget.bodyMax) {
    keyPoints.pop();
  }
  const bodyLength = fixedLength + locale.count(keyPoints.map(point => point.text).join(" "));
  if (lead.text.length > lengthBudget.blufMaxChars || bodyLength > lengthBudget.bodyMax) {
    return refused("BUDGET_UNSATISFIABLE", "The lead, first point, notice and required caveats exceed the budget.");
  }
  return {
    ok: true, draftKind: "preliminary-draft", bluf: null, readerQuestion: input.question, provisionalLead: lead,
    draftNotice: locale.notice, keyPoints, caveats, notDecided: locale.notDecided,
    conflicts: [], unknowns: [], risks: [], omittedForAudience: [], distributionFlags: [],
    sentenceMap: [
      { sentenceIndex: 0, section: "provisionalLead", refIds: [lead.refId] },
      ...keyPoints.map((point, index) => ({ sentenceIndex: index + 1, section: "keyPoints", refIds: [point.refId] })),
    ],
    stats: { bodyLength, bodyUnit: locale.unit, blufChars: lead.text.length, itemsIn: items.length, itemsUsed: keyPoints.length },
  };
}

module.exports = { brief };
