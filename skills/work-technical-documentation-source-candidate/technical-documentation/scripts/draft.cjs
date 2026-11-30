"use strict";

const words = {
  "en-US": { "depends-on": "depends on", "reads-from": "reads from", "writes-to": "writes to" },
  "zh-CN": { "depends-on": "依赖", "reads-from": "读取自", "writes-to": "写入" },
};

function draft(input) {
  if (input.syntheticOnly !== true || input.docType !== "architecture" || input.audience !== "author-team") {
    throw Error("S179_INTERNAL_ARCHITECTURE_DRAFT_REQUIRED");
  }
  const sourceIds = new Set(input.sources.map(source => source.sourceId));
  if (sourceIds.size !== input.sources.length) throw Error("S179_DUPLICATE_SOURCE");
  const factIds = new Set();
  const claims = input.facts.map(fact => {
    if (factIds.has(fact.factId)) throw Error("S179_DUPLICATE_FACT");
    factIds.add(fact.factId);
    return { ...fact, claimState: sourceIds.has(fact.evidenceRef) ? "evidenced" : "unverified" };
  });
  const chinese = input.locale === "zh-CN";
  const section = (kind, title, rows) => ({
    kind, title, claims: rows,
    content: rows.map(row => {
      const marker = row.claimState === "unverified" ? (chinese ? "[未核实] " : "[Unverified] ") : "";
      const basis = chinese ? "设计草案记录：" : "The design draft records that ";
      const citation = row.claimState === "evidenced" ? ` [${row.evidenceRef}]` : "";
      return `- ${marker}${basis}${row.component} ${words[input.locale][row.relation]} ${row.counterpart}.${citation}`;
    }).join("\n"),
  });
  return {
    scope: "synthetic-technical-documentation", status: "draft", docType: input.docType,
    audience: input.audience, readerTask: input.readerTask,
    sections: [
      section("high-level-design", chinese ? "高层设计" : "High-level design", claims.filter(row => row.relation === "depends-on")),
      section("data-flow", chinese ? "数据流" : "Data flow", claims.filter(row => row.relation !== "depends-on")),
    ],
    metadata: { ...input.metadata, lastVerifiedAt: null, verifiedBy: null },
    publishReadiness: Object.values(input.metadata).some(item => item === null) ? "needs-metadata" : "ready-for-review",
    sourceVersions: input.sources, provenance: input.provenance,
    unverifiedClaimCount: claims.filter(row => row.claimState === "unverified").length,
    requiresHumanReview: true,
  };
}

module.exports = { draft };
