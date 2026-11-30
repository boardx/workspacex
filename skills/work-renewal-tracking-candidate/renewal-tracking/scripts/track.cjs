"use strict";

const oneDay = 86400000;
const isoDay = value => Date.parse(`${value}T00:00:00.000Z`);

function track(input) {
  const { scope, register } = input;
  const ids = register.agreements.map(item => item.agreementId);
  if (new Set(ids).size !== ids.length) throw Error("S116_DUPLICATE_AGREEMENT_ID");
  const overlayMatches = scope.jurisdiction === register.jurisdiction;
  const renewals = overlayMatches ? register.agreements.map(agreement => {
    const { agreementId, source, termsAnchor, automatic, renewalOn, noticeDays, recordedNotice } = agreement;
    const row = { agreementId, terms: { source, termsAnchor, automatic, renewalOn, noticeDays },
      notice: recordedNotice, cutoff: null, daysUntilCutoff: null };
    if (automatic === false) return { ...row, status: "not-automatic" };
    if (automatic === null || renewalOn === null || noticeDays === null) return { ...row, status: "terms-unknown" };
    const cutoffDate = new Date(isoDay(renewalOn) - noticeDays * oneDay).toISOString();
    if (!/^\d{4}-/.test(cutoffDate)) return { ...row, status: "terms-unknown" };
    const cutoff = cutoffDate.slice(0, 10);
    const daysUntilCutoff = (isoDay(cutoff) - isoDay(scope.asOf)) / oneDay;
    let status;
    if (recordedNotice) {
      status = recordedNotice.sentOn > scope.asOf ? "notice-date-unverified"
        : recordedNotice.sentOn <= cutoff ? "recorded-on-time" : "recorded-after-cutoff";
    } else {
      status = daysUntilCutoff < 0 ? "cutoff-passed-without-record"
        : daysUntilCutoff === 0 ? "due-today"
        : daysUntilCutoff <= register.reviewLeadDays ? "within-review-window" : "outside-review-window";
    }
    return { ...row, cutoff, daysUntilCutoff, status };
  }) : [];
  const unknown = renewals.some(row => row.status === "terms-unknown" || row.status === "notice-date-unverified");
  const upcoming = renewals.some(row => row.status === "due-today" || row.status === "within-review-window");
  const past = renewals.some(row => row.status === "cutoff-passed-without-record" || row.status === "recorded-after-cutoff");
  return {
    scope,
    summary: overlayMatches ? "pending-human-review" : "blocked-overlay",
    sourceRefs: { register: register.source },
    renewals,
    assumptions: ["calendar-days-from-supplied-terms-only"],
    recommendedActions: [
      ...(!overlayMatches ? ["select-matching-register"] : []),
      ...(unknown ? ["confirm-missing-terms-or-notice"] : []),
      ...(upcoming ? ["review-upcoming-cutoff"] : []),
      ...(past ? ["review-past-cutoff"] : []),
    ],
    validation: { overlayMatches, termsComplete: overlayMatches && !unknown },
    humanDecisionRequired: true,
  };
}

module.exports = { track };
