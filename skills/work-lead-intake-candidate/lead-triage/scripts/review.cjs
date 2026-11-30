"use strict";

function triageOrganizationLead(input) {
  if (input.syntheticOnly !== true) throw new Error("S025_SYNTHETIC_INPUT_REQUIRED");
  const { organizationId, accountMatch, fit, signals } = input;
  if ([fit, ...Object.values(signals)].some(row => row.state === "observed" && row.evidence.organizationId !== organizationId)) {
    throw new Error("S025_EVIDENCE_SCOPE_MISMATCH");
  }
  const scale = ["low", "medium", "high"];
  const base = signals.sourceQuality.state === "observed" ? signals.sourceQuality.strength : "low";
  const boostApplied = (signals.messageSpecificity.state === "observed" && signals.messageSpecificity.strength === "high") ||
    [signals.priorEngagement, signals.timingTrigger].some(row => row.state === "observed" && row.strength !== "low");
  const level = scale[Math.min(2, scale.indexOf(base) + Number(boostApplied))];
  const tier = fit.state === "observed" ? fit.tier : "absent";
  const strongFit = tier === "A" || tier === "B";
  let priority = "P2";
  if (tier !== "deprioritize" && level === "high") priority = strongFit ? "P0" : "P1";
  if (strongFit && level === "medium") priority = "P1";
  let reason = "matrix";
  if (accountMatch !== "unique") {
    priority = "hold";
    reason = accountMatch === "ambiguous" ? "account-ambiguous" : "account-not-queried";
  }

  return {
    summary: "Review organization fit and intent separately before routing.",
    organizationId, accountMatch, fit, signals, intent: { base, boostApplied, level }, priority, reason, route: "unassigned",
    assumptions: ["synthetic-organization-records-only"], riskFlags: ["human-review-and-routing-required"],
    validation: "checked-source-scope-and-separated-fit-from-intent",
    recommendation: "review-triage-and-resolve-unconfirmed-account", humanReviewRequired: true,
  };
}
module.exports = { triageOrganizationLead };
