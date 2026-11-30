"use strict";

const { createHash } = require("node:crypto");

const labels = {
  "en-US": {
    Decision: "decision", Fact: "fact", Definition: "definition", Procedure: "procedure",
    "Open question": "open-question", Commitment: "commitment-pointer", Opinion: "opinion",
  },
  "zh-CN": {
    "决定": "decision", "事实": "fact", "定义": "definition", "步骤": "procedure",
    "待回答": "open-question", "承诺": "commitment-pointer", "意见": "opinion",
  },
};

const digest = value => createHash("sha256").update(value).digest("hex");

function capture(input) {
  const { source, captureContext, generatedAt, maxRecords } = input;
  const localeLabels = labels[input.locale];
  if (input.syntheticOnly !== true || captureContext !== "sweep" || input.domainProfile !== "general" ||
      !localeLabels || !["personal", "project"].includes(source?.sourceLayer) ||
      !Number.isInteger(maxRecords) || maxRecords < 1 || maxRecords > 50) {
    return { ok: false, error: { code: "CAPTURE_INPUT_INVALID", detail: "Unsupported capture input." } };
  }
  if (digest(source.content) !== source.sha256) {
    return { ok: false, error: { code: "CAPTURE_SOURCE_VERSION_GONE", detail: "The requested source snapshot cannot be verified." } };
  }

  const records = [];
  const dropped = [];
  const gaps = [];
  const blockers = [];
  const seen = new Set();
  for (const [index, line] of source.content.split(/\r?\n/u).entries()) {
    if (!line.trim()) continue;
    const anchor = `L${index + 1}`;
    const match = /^\s*([^:：]{1,20})\s*[:：]\s*(.\S|\S)(.*)$/u.exec(line);
    const captureKind = match && Object.hasOwn(localeLabels, match[1].trim()) ? localeLabels[match[1].trim()] : null;
    const quote = match?.[0].trim() ?? "";
    if (!captureKind || quote.length > 280) {
      dropped.push({ unitRef: anchor, reason: "no-verbatim-support" });
      continue;
    }
    if (captureKind === "opinion") {
      dropped.push({ unitRef: anchor, reason: "opinion-only" });
      continue;
    }
    const statement = quote.slice(quote.search(/[:：]/u) + 1).trim();
    const normalized = statement.normalize("NFKC").toLowerCase().replace(/\s+/gu, " ");
    if (seen.has(normalized) || records.length === maxRecords) continue;
    seen.add(normalized);

    const recordId = digest(JSON.stringify([source.sourceId, source.sourceVersionId, anchor]));
    const record = {
      recordId, sourceId: source.sourceId, sourceVersionId: source.sourceVersionId, observedAt: source.observedAt,
      entityRefs: [], statement, captureKind, evidence: [{ quote, anchor, stance: "supporting" }],
      validFrom: source.observedAt, reviewTriggers: [], proposedLayer: source.sourceLayer, intent: "new",
    };
    if (captureKind === "open-question") {
      gaps.push({ question: statement, askedIn: { sourceId: source.sourceId, anchor }, reason: "no-authoritative-answer" });
    } else if (captureKind !== "commitment-pointer") {
      record.writePath = "proposed-unwired";
      blockers.push({ recordId, code: "CAPTURE_WRITE_PATH_UNWIRED", detail: "This candidate never writes knowledge." });
    }
    records.push(record);
  }
  return {
    ok: true, proposalId: digest(JSON.stringify([source.sourceId, source.sourceVersionId, source.sha256])),
    captureContext, maxLayer: source.sourceLayer, records, dropped, gaps, blockers, generatedAt,
  };
}

module.exports = { capture };
