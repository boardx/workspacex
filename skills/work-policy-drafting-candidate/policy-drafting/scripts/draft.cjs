"use strict";

const { createHash } = require("node:crypto");
const hash = text => createHash("sha256").update(text, "utf8").digest("hex");

function assemble(input) {
  const { scope, baseline, changeBrief } = input;
  const overlayMatches = scope.jurisdiction === baseline.jurisdiction && scope.jurisdiction === changeBrief.jurisdiction;
  const baselineMatchesBrief = scope.policyId === baseline.policyId && scope.policyId === changeBrief.policyId &&
    baseline.source.versionId === changeBrief.baselineVersionId && baseline.source.versionId !== changeBrief.source.versionId;
  const sections = new Map();
  const seenChanges = new Set();
  for (const row of baseline.sections) {
    if (sections.has(row.sectionId)) throw Error("S111_DUPLICATE_BASELINE_SECTION");
    sections.set(row.sectionId, { ...row, origin: "baseline" });
  }
  const findings = [];
  if (overlayMatches && baselineMatchesBrief) {
    for (const proposal of changeBrief.changes) {
      if (seenChanges.has(proposal.sectionId)) throw Error("S111_DUPLICATE_PROPOSAL");
      seenChanges.add(proposal.sectionId);
      const previous = sections.get(proposal.sectionId);
      const finding = { sectionId: proposal.sectionId, briefAnchor: proposal.anchor, baselineAnchor: previous?.anchor ?? null };
      let status;
      if (proposal.intent === "replace") {
        status = !previous ? "section-missing"
          : hash(previous.text) !== proposal.expectedTextSha256 ? "expected-text-mismatch"
          : "drafted-replacement";
      } else {
        status = previous ? "already-present" : "drafted-addition";
      }
      if (status === "drafted-replacement" || status === "drafted-addition") {
        sections.set(proposal.sectionId, {
          sectionId: proposal.sectionId, text: proposal.proposedText, origin: "change-brief", anchor: proposal.anchor,
        });
      }
      findings.push({ ...finding, status });
    }
  }
  const draftAvailable = overlayMatches && baselineMatchesBrief;
  return {
    scope,
    summary: !overlayMatches ? "blocked-overlay" : !baselineMatchesBrief ? "blocked-source" : "pending-human-review",
    evidence: { baseline: baseline.source, changeBrief: changeBrief.source },
    draftSections: draftAvailable ? [...sections.values()] : [],
    findings,
    assumptions: ["synthetic-review-draft-only"],
    recommendedActions: draftAvailable ? [
      ...(findings.some(row => !row.status.startsWith("drafted-")) ? ["confirm-current-section"] : []),
      "review-proposed-draft",
    ] : ["select-matching-policy-and-brief"],
    validation: { overlayMatches, baselineMatchesBrief },
    humanDecisionRequired: true,
  };
}

module.exports = { assemble };
