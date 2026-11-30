"use strict";

function verifyDay(value) {
  const millis = Date.parse(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(millis) || new Date(millis).toISOString().slice(0, 10) !== value) {
    throw new Error("S120_INVALID_DAY");
  }
}

function reviewDemandPacket(input) {
  if (input.syntheticOnly !== true) throw new Error("S120_SYNTHETIC_INPUT_REQUIRED");
  const { scope, request, policy, materials } = input;
  if (policy.projectId !== scope.projectId || policy.kind !== request.kind ||
      materials.some(item => item.projectId !== scope.projectId || item.packetId !== scope.packetId)) {
    throw new Error("S120_PACKET_SCOPE_MISMATCH");
  }
  const slots = new Set(policy.requiredSlots);
  if (slots.size !== policy.requiredSlots.length || !slots.has("request-copy") ||
      new Set(materials.map(item => item.itemId)).size !== materials.length) {
    throw new Error("S120_INVALID_REQUIREMENT_OR_MATERIAL");
  }
  const issues = [];
  if (request.declaredRegion === "unknown") issues.push("region-unknown");
  else if (request.declaredRegion !== policy.region) issues.push("policy-region-mismatch");
  if (request.receivedOn === null) issues.push("received-date-unknown");
  else verifyDay(request.receivedOn);
  if (request.declaredReplyBy === null) issues.push("reply-date-unstated");
  else {
    verifyDay(request.declaredReplyBy.date);
    if (request.receivedOn !== null && request.declaredReplyBy.date < request.receivedOn) {
      issues.push("declared-date-order-conflict");
    }
  }
  if (request.stewardRef === null) issues.push("steward-unknown");

  const checklist = policy.requiredSlots.map(slot => {
    const evidence = materials.filter(item => item.slot === slot).map(({ itemId, source, status }) => ({ itemId, source, status }));
    const status = !evidence.length ? "missing" : evidence.length > 1 ? "conflicting"
      : evidence[0].status === "needs-review" ? "pending-review" : "declared-readable";
    return { slot, status, evidence };
  });
  // An unstated reply date is highlighted without guessing a due date or
  // blocking review solely for that omission.
  const held = checklist.some(item => item.status !== "declared-readable") || issues.some(issue => issue !== "reply-date-unstated");
  return {
    summary: "Review the administrative demand packet and its outstanding evidence.",
    scope, kind: request.kind, state: held ? "held-for-review" : "ready-for-administrative-review",
    policySource: policy.source, dates: { receivedOn: request.receivedOn, declaredReplyBy: request.declaredReplyBy },
    checklist, issues, extraItemIds: materials.filter(item => !slots.has(item.slot)).map(item => item.itemId),
    validation: "checked-administrative-packet-scope-and-evidence-slots", assumptions: ["synthetic-intake-policy-only"],
    riskFlags: ["source-authority-unverified", "no-legal-deadline-determined"],
    recommendation: "review-packet-and-resolve-evidence-gaps", humanReviewRequired: true,
  };
}

module.exports = { reviewDemandPacket };
