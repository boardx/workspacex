"use strict";

function triage(input) {
  const serviceIds = input.checklist.services.map(({ serviceId }) => serviceId);
  if (new Set(serviceIds).size !== serviceIds.length) throw Error("S105_DUPLICATE_SERVICE_REQUIREMENT");
  const overlayMatches = input.scope.jurisdiction === input.checklist.jurisdiction;
  const services = input.checklist.services.map(({ serviceId, window, minUptimeBps }) => {
    if (!overlayMatches) return { serviceId, status: "overlay-mismatch", deltaBps: null, anchors: [] };
    const service = input.agreement.commitments.filter(item => item.serviceId === serviceId);
    const comparable = service.filter(item => item.window === window);
    const values = new Set(comparable.map(item => item.uptimeBps));
    const anchors = (comparable.length ? comparable : service).map(item => item.anchor);
    if (!values.size) return { serviceId, status: service.length ? "window-mismatch" : "missing", deltaBps: null, anchors };
    if (values.size > 1) return { serviceId, status: "conflicting", deltaBps: null, anchors };
    const deltaBps = comparable[0].uptimeBps - minUptimeBps;
    return { serviceId, status: deltaBps >= 0 ? "meets-floor" : "below-floor", deltaBps, anchors };
  });
  const provision = input.agreement.renewal;
  const noticeDays = overlayMatches ? provision?.noticeDays ?? null : null;
  const anchor = overlayMatches ? provision?.anchor ?? null : null;
  let renewalStatus = "overlay-mismatch";
  if (overlayMatches) {
    if (provision?.automatic === false) renewalStatus = "not-automatic";
    else if (provision?.automatic !== true || noticeDays === null) renewalStatus = "unknown";
    else renewalStatus = noticeDays > input.checklist.maxNoticeDays ? "above-limit" : "within-limit";
  }
  const unknownServiceIds = services
    .filter(item => ["missing", "window-mismatch", "conflicting", "overlay-mismatch"].includes(item.status))
    .map(item => item.serviceId);
  const hasUnknown = overlayMatches && unknownServiceIds.length > 0;
  const hasDeviation = services.some(item => item.status === "below-floor");
  return {
    scope: input.scope,
    summary: overlayMatches ? "pending-review" : "blocked-overlay",
    evidence: { agreement: input.agreement.source, checklist: input.checklist.source },
    services,
    renewal: { status: renewalStatus, noticeDays, anchor },
    assumptions: ["synthetic-service-and-renewal-checklist"],
    unknownServiceIds,
    recommendedActions: [
      ...(!overlayMatches ? ["select-matching-checklist"] : []),
      ...(hasUnknown ? ["confirm-service-terms"] : []),
      ...(hasDeviation ? ["review-service-deviations"] : []),
      ...(renewalStatus === "unknown" ? ["confirm-renewal-terms"] : []),
      ...(renewalStatus === "above-limit" ? ["review-renewal-notice"] : []),
    ],
    validation: {
      overlayMatches,
      servicesMeetFloor: services.every(item => item.status === "meets-floor"),
      renewalKnown: overlayMatches && renewalStatus !== "unknown",
    },
    riskFlags: [
      ...(!overlayMatches ? ["overlay-mismatch"] : []),
      ...(hasUnknown ? ["service-unknown"] : []),
      ...(hasDeviation ? ["service-deviation"] : []),
      ...(renewalStatus === "unknown" ? ["renewal-unknown"] : []),
      ...(renewalStatus === "above-limit" ? ["renewal-deviation"] : []),
    ],
    humanDecisionRequired: true,
  };
}

module.exports = { triage };
