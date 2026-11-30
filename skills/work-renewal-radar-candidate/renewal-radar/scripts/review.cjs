"use strict";

const msPerDay = 86_400_000;
const numericDay = (value) => Date.parse(`${value}T00:00:00.000Z`) / msPerDay;
function formatDay(value) {
  const formatted = new Date(value * msPerDay).toISOString().split("T")[0];
  if (formatted.length !== 10) throw new Error("S033_DATE_OUT_OF_RANGE");
  return formatted;
}

function review({ scope, snapshot, policy }) {
  if (snapshot.source.versionId === policy.source.versionId) throw new Error("S033_SOURCE_COLLISION");
  if (new Set(snapshot.contracts.map(contract => contract.contractId)).size !== snapshot.contracts.length) throw new Error("S033_DUPLICATE_CONTRACT");
  const start = numericDay(scope.asOf);
  const end = start + scope.windowDays;
  const calendar = [];
  for (const contract of snapshot.contracts) {
    const { contractId, expiresOn, autoRenews, noticeDays, signal, anchor } = contract;
    const expiration = expiresOn === null ? null : numericDay(expiresOn);
    if (expiration !== null && (expiration < start || expiration > end)) continue;
    const termsKnown = expiration !== null && autoRenews !== null && (!autoRenews || noticeDays !== null);
    const deadline = termsKnown ? expiration - (autoRenews ? noticeDays : 0) : null;
    const action = deadline === null ? null : deadline - (autoRenews ? policy.internalLeadDays : policy.procurementLeadDays);

    let verdict = "insufficient-evidence";
    let reason = termsKnown ? "signals-unverified" : "terms-unverified";
    if (signal === "non-renewal-notice-received" || signal === "health-red") {
      verdict = "at-risk";
      reason = signal;
    } else if (signal === "open-escalation") {
      verdict = "needs-attention";
      reason = signal;
    } else if (termsKnown && signal === "recent-activity") {
      verdict = "on-track";
      reason = signal;
    }
    calendar.push({
      contractId, anchor, expiresOn,
      noticeDeadline: autoRenews && deadline !== null ? formatDay(deadline) : null,
      actionBy: action === null ? null : formatDay(action),
      verdict, reason,
    });
  }
  calendar.sort((a, b) => {
    const byDate = (a.actionBy ?? "9999-99-99").localeCompare(b.actionBy ?? "9999-99-99");
    return byDate || (a.contractId < b.contractId ? -1 : a.contractId > b.contractId ? 1 : 0);
  });
  const unknowns = calendar.filter(row => row.actionBy === null || row.verdict === "insufficient-evidence").map(row => row.contractId);
  const riskFlags = calendar.filter(row => row.verdict === "at-risk" || row.verdict === "needs-attention").map(row => row.contractId);
  return {
    summary: "pending-renewal-review",
    scope,
    evidence: { snapshot: snapshot.source, policy: policy.source },
    calendar,
    unknowns,
    riskFlags,
    assumptions: ["synthetic-utc-calendar-days"],
    recommendedActions: [
      ...(unknowns.length ? ["verify-missing-terms-or-signals"] : []),
      ...(riskFlags.length ? ["review-flagged-renewals"] : []),
    ],
    validation: { completeWithinWindow: unknowns.length === 0 },
    humanDecisionRequired: true,
  };
}

module.exports = { review };
