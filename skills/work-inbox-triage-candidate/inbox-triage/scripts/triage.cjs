"use strict";

function utc(value) {
  const time = Date.parse(value);
  if (!Number.isFinite(time) || new Date(time).toISOString() !== value) throw new Error("S150_INVALID_UTC");
  return time;
}

function triageItem(item, asOf, horizon) {
  const received = utc(item.receivedAt);
  if (received > asOf) throw new Error("S150_RECEIPT_AFTER_SNAPSHOT");

  let deadlineState = item.deadline.kind;
  if (item.deadline.kind === "known") {
    const deadline = utc(item.deadline.at);
    deadlineState = deadline < asOf ? "overdue" : deadline <= horizon ? "within-review-horizon" : "future";
  }
  const issues = [];
  if (item.state === "reference-only" && item.deadline.kind === "known") issues.push("reference-deadline-conflict");
  if (item.state === "unclear") issues.push("state-unclear");
  if (item.state !== "reference-only" && item.ownerRef === null) issues.push("owner-unknown");
  if (item.state !== "reference-only" && item.deadline.kind === "unknown") issues.push("deadline-unknown");
  if (item.state === "waiting-for-input" && item.blockingRef === null) issues.push("blocking-reference-unknown");

  let queue;
  if (item.state !== "reference-only" && ["overdue", "within-review-horizon"].includes(deadlineState)) {
    queue = "deadline-review";
  } else if (issues.length > 0) {
    queue = "needs-clarification";
  } else if (item.state === "action-requested") {
    queue = "action-review";
  } else if (item.state === "waiting-for-input") {
    queue = "waiting-review";
  } else {
    queue = "reference-review";
  }
  return { ...item, queue, deadlineState, issues };
}

function triageInbox(input) {
  if (input.syntheticOnly !== true) throw new Error("S150_SYNTHETIC_INPUT_REQUIRED");
  const { scope, reviewHorizonHours, items } = input;
  const asOf = utc(input.asOf);
  const horizon = asOf + reviewHorizonHours * 3_600_000;
  if (new Set(items.map(item => item.itemId)).size !== items.length ||
      new Set(items.map(item => item.threadId)).size !== items.length) throw new Error("S150_DUPLICATE_IDENTITY");

  return {
    summary: "Review declared inbox deadlines, pending dependencies and metadata gaps.",
    scope, asOf: input.asOf, reviewHorizonHours, items: items.map(item => triageItem(item, asOf, horizon)),
    validation: "compared-declared-thread-state-and-deadline", assumptions: ["synthetic-thread-metadata-only"],
    recommendation: "review-queues-and-resolve-unknowns", riskFlags: ["source-authority-unverified"],
    humanReviewRequired: true,
  };
}

module.exports = { triageInbox };
